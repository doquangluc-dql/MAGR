"""
Khoanh vùng lỗi sai trên ảnh bài làm (error localization).

Thay vì bắt model tự dò tọa độ trên cả trang ảnh (kém chính xác), ta cho model:
  - ảnh đã vẽ sẵn các vùng B1..Bn của Unlimited-OCR,
  - nội dung đã chép (transcript) của từng vùng,
  - các ý bị chấm sai (barem + nhận xét của bước chấm điểm).
Model chỉ cần (1) chọn vùng chứa nguyên nhân gốc của lỗi, (2) khoanh hẹp phần sai bên trong vùng đó.
Khung hẹp không hợp lệ / lệch khỏi vùng -> lùi về khoanh cả vùng, nên luôn chỉ ra được chỗ sai.

Tọa độ hệ thống: [x1, y1, x2, y2] thang 0-999 (giống Unlimited-OCR / ImageViewerWithBbox).
Tọa độ trao đổi với Gemini: box_2d = [ymin, xmin, ymax, xmax] thang 0-1000 (định dạng Gemini được huấn luyện).
"""
import json
from typing import Any, Dict, List, Optional, Tuple

from transcriber import (
    DEFAULT_TRANSCRIBE_MODEL,
    call_transcriber,
    draw_regions,
    load_image,
    to_jpeg_b64,
)

LARGE_REGION_HEIGHT = 150  # vùng cao hơn ~15% ảnh (cả đoạn văn) -> khoanh lại trên ảnh cắt phóng to
CROP_PAD = 20  # lề quanh vùng khi cắt (thang 0-999)

REFINE_PROMPT = r"""This image is a crop of one region of a student's handwritten math solution.
The student made an error here. The erroneous part is shown below in LaTeX, with the wrong part wrapped in \textcolor{red}{...}:
{focus}
Grader's note: {note}

Find that wrong part in THIS crop and return a TIGHT box_2d = [ymin, xmin, ymax, xmax] (normalized 0-1000 relative to this
crop) around ONLY the red part. If the red part spans several handwritten lines, return one box per line (at most 3).
If you cannot find it, return an empty list. Return ONLY JSON matching the schema."""

REFINE_SCHEMA = {
    "type": "object",
    "properties": {"boxes": {"type": "array", "items": {"type": "array", "items": {"type": "number"}}}},
    "required": ["boxes"],
    "additionalProperties": False,
}


def _refine_in_crop(img, region: List[int], focus: str, note: str, api_key: str, model: str) -> List[List[int]]:
    """Khoanh lại trên ảnh cắt của vùng lớn, trả về khung theo tọa độ cả ảnh (thang 0-999)."""
    w, h = img.size
    cx1, cy1 = max(0, region[0] - CROP_PAD), max(0, region[1] - CROP_PAD)
    cx2, cy2 = min(999, region[2] + CROP_PAD), min(999, region[3] + CROP_PAD)
    crop = img.crop((cx1 * w / 999, cy1 * h / 999, cx2 * w / 999, cy2 * h / 999))
    prompt = REFINE_PROMPT.replace("{focus}", focus).replace("{note}", note)
    result, _ = call_transcriber(to_jpeg_b64(crop), prompt, REFINE_SCHEMA, api_key, model)
    out = []
    for b in (result.get("boxes") or [])[:3]:
        local = _from_gemini_box(b)
        if not local:
            continue
        sx, sy = (cx2 - cx1) / 999, (cy2 - cy1) / 999
        out.append([round(cx1 + local[0] * sx), round(cy1 + local[1] * sy), round(cx1 + local[2] * sx), round(cy1 + local[3] * sy)])
    return out

MAX_MARKS_PER_STEP = 3
OUTSIDE = "OUTSIDE"  # lỗi nằm ngoài mọi vùng đã phát hiện
REGION_MARGIN = 15  # cho phép khung hẹp lệch ra ngoài vùng tối đa ~1.5% ảnh
MIN_SIDE = 12  # khung quá nhỏ (vd. đúng 1 chữ số) thì nới ra cho dễ nhìn

PROMPT_TEMPLATE = r"""You are a visual grading assistant for handwritten math exams.
A grader has already decided which rubric steps the student got wrong. Your job is to point to WHERE in the student's
handwritten solution each error is, so the student can see exactly what they did wrong.

The image shows the student's solution. A layout detector found the regions listed below; each region is drawn on the
image as a thin colored rectangle labeled with its ID just above its top-left corner. For each region you also get what
the student wrote there (transcription). Coordinates are box_2d = [ymin, xmin, ymax, xmax], normalized 0-1000:
{regions}

Incorrect steps (from the grader):
{steps}

For EACH incorrect step:
1. Decide whether the error is VISIBLE in the written solution. If the step is simply missing (the student never wrote
   anything for it), return NO mark for that step.
2. Find the ROOT CAUSE, not just the final consequence:
   - copied a number wrong -> mark the wrong number, not the final result;
   - wrong operator / wrong sign -> mark the operator or sign;
   - wrong formula or wrong concept -> mark the expression where that formula/concept is written;
   - pure arithmetic slip (e.g. 2+2=5) -> mark the wrong result;
   - wrong conclusion / wrong yes-no answer -> mark that conclusion word or phrase.
3. Choose `region_id`: the region that contains the root cause (use "OUTSIDE" only if it is not inside any region).
4. Give a TIGHT `box_2d` around ONLY the wrong part (a symbol, number, short expression or short phrase), lying inside
   that region. If you cannot be that precise, box the whole line containing it - never the whole page.
5. `focus_area`: copy the short piece of the student's line that contains the error, exactly as written (do not
   correct it), formatted like the transcription: normal words as plain text, math inside $...$. Wrap exactly the wrong
   part in \textcolor{{red}}{{...}} (inside or outside the $...$).
   Examples: "Is $4.5+5.8>10.2$? \textcolor{{red}}{{NO}}"  |  "$x_2 = \frac{{5+1}}{{2}} = \textcolor{{red}}{{4}}$"
6. Several errors far apart for the same step -> several marks (at most 3 per step). Errors close together -> one mark.
7. Never mark correct work. If you are unsure where the error is, return no mark for that step.

Return ONLY JSON matching the schema."""


def _to_gemini_box(b: List[int]) -> List[int]:
    x1, y1, x2, y2 = b
    return [round(y1 * 1000 / 999), round(x1 * 1000 / 999), round(y2 * 1000 / 999), round(x2 * 1000 / 999)]


def _from_gemini_box(b: List[float]) -> Optional[List[int]]:
    if not isinstance(b, list) or len(b) != 4:
        return None
    try:
        ymin, xmin, ymax, xmax = [float(v) for v in b]
    except (TypeError, ValueError):
        return None
    to999 = lambda v: int(round(min(1000.0, max(0.0, v)) * 999 / 1000))
    x1, y1, x2, y2 = to999(xmin), to999(ymin), to999(xmax), to999(ymax)
    if x2 <= x1 or y2 <= y1:
        return None
    return [x1, y1, x2, y2]


def _fit_into_region(box: Optional[List[int]], region: Optional[List[int]]) -> Tuple[List[int], bool]:
    """Ép khung hẹp vào trong vùng đã chọn. Trả về (khung, có_dùng_khung_hẹp_không)."""
    if box is None:
        return (list(region), False) if region else ([0, 0, 999, 999], False)
    if region:
        rx1, ry1, rx2, ry2 = region
        # Khung lệch hẳn khỏi vùng (giao nhau quá ít) -> không tin, khoanh cả vùng
        ix = max(0, min(box[2], rx2) - max(box[0], rx1))
        iy = max(0, min(box[3], ry2) - max(box[1], ry1))
        area = (box[2] - box[0]) * (box[3] - box[1])
        if area <= 0 or ix * iy < 0.5 * area:
            return list(region), False
        box = [
            max(box[0], rx1 - REGION_MARGIN), max(box[1], ry1 - REGION_MARGIN),
            min(box[2], rx2 + REGION_MARGIN), min(box[3], ry2 + REGION_MARGIN),
        ]
    # Nới khung quá nhỏ cho dễ nhìn
    x1, y1, x2, y2 = box
    if x2 - x1 < MIN_SIDE:
        c = (x1 + x2) // 2
        x1, x2 = max(0, c - MIN_SIDE // 2), min(999, c + MIN_SIDE // 2)
    if y2 - y1 < MIN_SIDE:
        c = (y1 + y2) // 2
        y1, y2 = max(0, c - MIN_SIDE // 2), min(999, c + MIN_SIDE // 2)
    return [x1, y1, x2, y2], True


def build_prompt(regions: List[Dict[str, Any]], steps: List[Dict[str, Any]]) -> str:
    region_lines = "\n".join(
        f"{r['box_id']} box_2d={_to_gemini_box(r['bbox'])}: {json.dumps(r.get('latex') or '', ensure_ascii=False)}"
        for r in regions
    )
    step_lines = "\n".join(
        f"- {s['step_key']}: rubric expects {json.dumps(s['rubric'], ensure_ascii=False)}; "
        f"grader's note: {json.dumps(s['reasoning'], ensure_ascii=False)}"
        for s in steps
    )
    return PROMPT_TEMPLATE.format(regions=region_lines, steps=step_lines)


def build_schema(step_keys: List[str], region_ids: List[str]) -> Dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "marks": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "step_id": {"type": "string", "enum": step_keys},
                        "region_id": {"type": "string", "enum": region_ids + [OUTSIDE]},
                        "focus_area": {"type": "string"},
                        "box_2d": {"type": "array", "items": {"type": "number"}},
                    },
                    "required": ["step_id", "region_id", "focus_area", "box_2d"],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["marks"],
        "additionalProperties": False,
    }


def localize_errors(
    image_bytes: bytes,
    regions: List[Dict[str, Any]],
    incorrect_steps: List[Dict[str, Any]],
    api_key: str,
    model: str = DEFAULT_TRANSCRIBE_MODEL,
) -> Tuple[Dict[str, List[Dict[str, Any]]], Dict[str, Any]]:
    """
    regions: [{box_id, bbox [x1,y1,x2,y2] 0-999, latex}] (bài chép đã lưu)
    incorrect_steps: [{step_key, rubric_step_id, rubric, reasoning}]
    Trả về ({rubric_step_id: [{bbox, region_id, focus, precise}]}, usage)
    """
    regions = [r for r in regions if isinstance(r.get("bbox"), list) and len(r["bbox"]) == 4]
    if not regions or not incorrect_steps:
        return {}, {}

    clean = load_image(image_bytes)
    img = draw_regions(clean, regions)
    prompt = build_prompt(regions, incorrect_steps)
    schema = build_schema([s["step_key"] for s in incorrect_steps], [r["box_id"] for r in regions])
    result, usage = call_transcriber(to_jpeg_b64(img), prompt, schema, api_key, model)

    region_by_id = {r["box_id"]: r["bbox"] for r in regions}
    step_by_key = {s["step_key"]: s for s in incorrect_steps}
    marks: Dict[str, List[Dict[str, Any]]] = {}
    for m in result.get("marks") or []:
        step = step_by_key.get(m.get("step_id"))
        if not step:
            continue
        region_id = m.get("region_id")
        region = region_by_id.get(region_id)
        focus = " ".join(str(m.get("focus_area") or "").split())
        boxes = [_from_gemini_box(m.get("box_2d"))]
        # Vùng lớn (cả đoạn văn): khoanh lại trên ảnh cắt phóng to cho chính xác hơn
        if region and region[3] - region[1] > LARGE_REGION_HEIGHT and focus:
            try:
                refined = _refine_in_crop(clean, region, focus, step["reasoning"], api_key, model)
                if refined:
                    boxes = refined
            except Exception as e:  # bước phụ, lỗi thì giữ khung của bước 1
                print(f"[Localizer] ⚠️ Khoanh lại trên ảnh cắt lỗi: {e}")
        bucket = marks.setdefault(step["rubric_step_id"], [])
        for raw_box in boxes:
            bbox, precise = _fit_into_region(raw_box, region)
            if region is None and not precise:
                continue  # "OUTSIDE" mà khung cũng không hợp lệ -> bỏ
            if len(bucket) >= MAX_MARKS_PER_STEP or any(b["bbox"] == bbox for b in bucket):
                continue
            bucket.append({"bbox": bbox, "region_id": region_id if region else None, "focus": focus, "precise": precise})
    return {k: v for k, v in marks.items() if v}, usage
