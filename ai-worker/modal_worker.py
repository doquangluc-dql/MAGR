import os
import json
import requests
import modal
from fastapi import Header, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any, Optional

# Kế thừa hàm OCR mà bạn đã chỉnh sửa
from ocr_client import perform_ocr
from transcriber import DEFAULT_TRANSCRIBE_MODEL, transcribe_image
from localizer import localize_errors

# Khởi tạo App Modal
app = modal.App("magr-ai-worker")

# Định nghĩa môi trường cho AI Worker (Chỉ cần CPU và các thư viện cơ bản)
worker_image = (
    modal.Image.debian_slim(python_version="3.10")
    .pip_install("fastapi[standard]", "pydantic", "requests", "pillow")
    # Modal >= 1.0 không còn tự mount các module local; phải thêm các module này vào image
    .add_local_python_source("ocr_client", "transcriber", "localizer")
)

# Payload mong đợi từ Backend NestJS gửi sang
class GradingTask(BaseModel):
    submission_id: str
    image_url: Optional[str] = None
    s3_image_url: Optional[str] = None
    ocr_content: Optional[str] = None
    problem_description: Optional[str] = ""
    rubric_steps: List[Dict[str, Any]] = []
    # Bài chép theo vùng [{box_id, bbox, latex}] -> dùng để khoanh chỗ sai trên ảnh
    regions: Optional[List[Dict[str, Any]]] = None

# Payload chép bài (backend gửi khi giáo viên bấm chấm)
class TranscribeTask(BaseModel):
    submission_id: str
    image_url: str
    bboxes: Optional[List[Dict[str, Any]]] = None  # box Unlimited-OCR có sẵn; thiếu thì worker tự gọi OCR

# Payload soát barem (giáo viên bấm lưu câu hỏi)
class RubricCheckTask(BaseModel):
    problem_description: str
    rubric_steps: List[Dict[str, Any]] = []  # [{step_index, latex_content, max_score}]

# Cấu hình Secret để kéo biến môi trường từ file .env.production lên mây an toàn
env_path = os.path.join(os.path.dirname(__file__), "..", ".env.production")
try:
    my_secret = modal.Secret.from_dotenv(env_path)
    secrets_list = [my_secret]
except Exception:
    secrets_list = []

def check_worker_token(token: Optional[str]) -> None:
    """Có cấu hình WORKER_TOKEN thì chỉ backend (gửi header X-Worker-Token đúng) mới gọi được endpoint."""
    expected = os.getenv("WORKER_TOKEN")
    if expected and token != expected:
        raise HTTPException(status_code=401, detail="Unauthorized")

DEFAULT_MODEL = "google/gemma-4-31b-it"

def call_openrouter(prompt: str, schema: dict, api_key: str, model: str = DEFAULT_MODEL) -> dict:
    """
    Gọi OpenRouter API với Structured Outputs (json_schema) để chấm điểm từng bước.
    """
    url = "https://openrouter.ai/api/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://magr.ai",
        "X-Title": "MAGR Math Grader",
    }
    payload = {
        "model": model,
        "messages": [
            {"role": "user", "content": prompt}
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "math_step_evaluations",
                "strict": True,
                "schema": schema
            }
        },
        "temperature": 0.1
    }

    response = requests.post(url, headers=headers, json=payload, timeout=120)
    if response.status_code != 200:
        raise RuntimeError(f"OpenRouter API error ({response.status_code}): {response.text}")

    data = response.json()
    choices = data.get("choices", [])
    if not choices:
        raise RuntimeError(f"OpenRouter không trả về choices: {data}")

    message_content = choices[0].get("message", {}).get("content", "").strip()
    if not message_content:
        raise RuntimeError("OpenRouter trả về nội dung rỗng.")

    # Xử lý nếu mô hình bao bọc trong markdown code fence
    cleaned_content = message_content
    if cleaned_content.startswith("```json"):
        cleaned_content = cleaned_content[7:]
    elif cleaned_content.startswith("```"):
        cleaned_content = cleaned_content[3:]
    if cleaned_content.endswith("```"):
        cleaned_content = cleaned_content[:-3]
    cleaned_content = cleaned_content.strip()

    try:
        return json.loads(cleaned_content)
    except json.JSONDecodeError as err:
        raise RuntimeError(f"Không thể parse JSON từ phản hồi của OpenRouter: {err}. Phản hồi thô: {cleaned_content[:200]}")

# Alias call_gemma để tương thích với tên gọi của user
call_gemma = call_openrouter

@app.function(image=worker_image, timeout=300, secrets=secrets_list)
@modal.fastapi_endpoint(method="POST")
def grade_submission(task: GradingTask, x_worker_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """
    Webhook này sẽ được NestJS gọi khi giáo viên bấm "Chấm bài".
    Nó chạy Serverless (Scale = 0 khi rảnh).
    """
    check_worker_token(x_worker_token)
    print(f"[Modal Worker] 📝 Đang nhận yêu cầu chấm bài cho submission: {task.submission_id}")

    try:
        # 1. Lấy API key từ biến môi trường
        api_key = os.getenv("OPENROUTER_API_KEY") or os.getenv("API_KEY")
        if not api_key:
            raise ValueError("Thiếu biến môi trường OPENROUTER_API_KEY hoặc API_KEY trên server.")

        # 2. Nếu chưa có chữ (OCR) thì gọi hàm OCR
        content = task.ocr_content
        image_url = task.s3_image_url or task.image_url
        ocr_error = None
        if not content and image_url:
            print("[Modal Worker] ℹ️ Đang gọi Modal OCR...")
            ocr_res = perform_ocr(image_url, custom_id=task.submission_id)
            if ocr_res and ocr_res.get("status") == "success":
                content = ocr_res.get("full_text")
            elif ocr_res:
                ocr_error = ocr_res.get("error_message")
            else:
                ocr_error = "MODAL_OCR_URL chưa được cấu hình trên worker"

        # Không chấm khi không có nội dung bài làm: chấm một chuỗi rỗng sẽ cho 0 điểm
        # và khiến giáo viên tưởng học sinh làm sai hết.
        if not content or not content.strip():
            if ocr_error:
                raise RuntimeError(f"OCR thất bại, không thể chấm bài: {ocr_error}")
            if not image_url:
                raise RuntimeError("Bài nộp không có ảnh và không có nội dung OCR.")
            raise RuntimeError("OCR không nhận diện được chữ nào trong ảnh bài làm.")

        # 3. Chuẩn bị teacher_barem từ task.rubric_steps
        teacher_barem = []
        for idx, step in enumerate(task.rubric_steps):
            step_num = idx + 1
            latex_content = step.get("latex_content", "")
            teacher_barem.append(f"T{step_num}: {latex_content}")

        problem_description = task.problem_description or "Math Problem"

        # 4. Tạo prompt và gọi OpenRouter
        prompt = grading_prompt(teacher_barem, content, problem_description)
        selected_model = os.getenv("OPENROUTER_MODEL", DEFAULT_MODEL)
        print(f"[Modal Worker] 🧠 Bắt đầu gọi API OpenRouter ({selected_model}) để chấm {len(task.rubric_steps)} bước barem...")

        parsed_result = call_openrouter(prompt, json_schema, api_key, model=selected_model)

        # 5. Phân tích kết quả từ model
        step_evals = parsed_result.get("step_evaluations", [])
        eval_dict = {}
        for ev in step_evals:
            tid = str(ev.get("teacher_step_id", "")).strip().lower()
            eval_dict[tid] = ev

        evaluated_steps = []
        earned_score = 0.0

        for idx, step in enumerate(task.rubric_steps):
            step_id = step.get("id")
            step_idx = step.get("step_index", idx + 1)
            max_score = float(step.get("max_score", 0.0))

            t_key_label = f"t{idx + 1}"
            t_key_num = str(idx + 1)
            t_key_step_idx = f"t{step_idx}".lower()
            t_key_step_num = str(step_idx)

            matched_eval = (
                eval_dict.get(t_key_label) or
                eval_dict.get(t_key_num) or
                eval_dict.get(t_key_step_idx) or
                eval_dict.get(t_key_step_num)
            )

            if matched_eval:
                # bool("false") == True, nên phải xử lý cả trường hợp model trả về chuỗi
                raw_correct = matched_eval.get("is_correct", False)
                if isinstance(raw_correct, str):
                    is_correct = raw_correct.strip().lower() == "true"
                else:
                    is_correct = raw_correct is True
                # Gộp thành một đoạn liền (bỏ xuống dòng / khoảng trắng thừa)
                reasoning = " ".join(str(matched_eval.get("reasoning", "")).split())
                # Nghi barem sai / học sinh dùng cách giải hợp lệ khác -> báo giáo viên xem lại
                rubric_issue = " ".join(str(matched_eval.get("rubric_issue", "") or "").split()) or None
                is_marked_incorrect = not is_correct
                if is_correct:
                    earned_score += max_score
            else:
                is_marked_incorrect = True
                reasoning = "Hệ thống chưa đánh giá được ý này, giáo viên sẽ kiểm tra lại."
                rubric_issue = None

            evaluated_steps.append({
                "rubric_step_id": step_id,
                "is_marked_incorrect": is_marked_incorrect,
                "ai_reasoning": reasoning,
                "rubric_issue": rubric_issue,
                "error_marks": [],
                # dùng nội bộ cho bước khoanh lỗi
                "_step_index": step_idx,
                "_rubric": step.get("latex_content", ""),
                "_evaluated": matched_eval is not None,
            })

        # 6. Khoanh chỗ sai trên ảnh cho các ý bị chấm sai (cần bài chép theo vùng)
        localize_cost = None
        wrong = [s for s in evaluated_steps if s["is_marked_incorrect"] and s["_evaluated"]]
        if wrong and task.regions and image_url:
            try:
                img_res = requests.get(image_url, timeout=60)
                img_res.raise_for_status()
                marks, usage = localize_errors(
                    img_res.content,
                    task.regions,
                    [{"step_key": f"S{s['_step_index']}", "rubric_step_id": s["rubric_step_id"],
                      "rubric": s["_rubric"], "reasoning": s["ai_reasoning"]} for s in wrong],
                    api_key,
                    os.getenv("OPENROUTER_LOCALIZE_MODEL") or os.getenv("OPENROUTER_TRANSCRIBE_MODEL") or DEFAULT_TRANSCRIBE_MODEL,
                )
                for s in evaluated_steps:
                    s["error_marks"] = marks.get(s["rubric_step_id"], [])
                localize_cost = usage.get("cost")
                print(f"[Modal Worker] 🎯 Khoanh {sum(len(v) for v in marks.values())} chỗ sai cho {len(wrong)} ý sai")
            except Exception as e:
                # Khoanh lỗi chỉ là phần phụ: lỗi thì vẫn trả kết quả chấm bình thường
                print(f"[Modal Worker] ⚠️ Không khoanh được chỗ sai: {e}")
        for s in evaluated_steps:
            for k in ("_step_index", "_rubric", "_evaluated"):
                s.pop(k, None)

        earned_score = round(earned_score, 2)
        print(f"[Modal Worker] ✅ Hoàn tất chấm điểm submission {task.submission_id}: {earned_score} điểm.")
        return {
            "status": "success",
            "submission_id": task.submission_id,
            "total_score": earned_score,
            "steps": evaluated_steps
        }

    except Exception as e:
        error_msg = str(e)
        print(f"[Modal Worker] ❌ Lỗi chấm bài cho submission {task.submission_id}: {error_msg}")
        return {
            "status": "error",
            "submission_id": task.submission_id,
            "error_message": error_msg,
            "total_score": 0.0,
            "steps": []
        }

@app.function(image=worker_image, timeout=300, secrets=secrets_list)
@modal.fastapi_endpoint(method="POST")
def transcribe_submission(task: TranscribeTask, x_worker_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """
    Chép bài làm theo từng vùng box của Unlimited-OCR bằng Gemini (OPENROUTER_TRANSCRIBE_MODEL).
    Trả về regions [{box_id, bbox, type, latex, unclear}] để backend lưu và tái sử dụng.
    """
    check_worker_token(x_worker_token)
    print(f"[Transcriber] 📝 Chép bài cho submission: {task.submission_id}")
    try:
        api_key = os.getenv("OPENROUTER_API_KEY") or os.getenv("API_KEY")
        if not api_key:
            raise ValueError("Thiếu biến môi trường OPENROUTER_API_KEY trên server.")
        model = os.getenv("OPENROUTER_TRANSCRIBE_MODEL") or DEFAULT_TRANSCRIBE_MODEL

        # 1. Box: dùng box có sẵn, nếu chưa có thì gọi Unlimited-OCR để lấy
        bboxes = task.bboxes
        ocr_note = None
        if not bboxes:
            print("[Transcriber] ℹ️ Chưa có box, gọi Modal OCR...")
            ocr_res = perform_ocr(task.image_url, custom_id=task.submission_id)
            if ocr_res and ocr_res.get("status") == "success" and ocr_res.get("bboxes"):
                bboxes = ocr_res["bboxes"]
            else:
                ocr_note = (ocr_res or {}).get("error_message") or "OCR không trả về box"
                print(f"[Transcriber] ⚠️ Không lấy được box ({ocr_note}), chép cả trang thành một vùng.")

        # 2. Tải ảnh và chép theo vùng
        img_res = requests.get(task.image_url, timeout=60)
        img_res.raise_for_status()
        result = transcribe_image(img_res.content, bboxes, api_key, model)

        cost = result["usage"].get("cost")
        print(f"[Transcriber] ✅ Xong {len(result['regions'])} vùng, chi phí ${cost}")
        return {
            "status": "success",
            "submission_id": task.submission_id,
            "image_url": task.image_url,
            "ocr_bboxes": bboxes,  # trả lại để backend lưu nếu worker vừa tự gọi OCR
            "ocr_note": ocr_note,
            **result,
        }
    except Exception as e:
        print(f"[Transcriber] ❌ Lỗi chép bài {task.submission_id}: {e}")
        return {"status": "error", "submission_id": task.submission_id, "error_message": str(e)}

RUBRIC_CHECK_PROMPT = """You are an experienced math teacher reviewing a grading rubric (barem) written by a colleague
BEFORE it is used to grade students. The rubric is a list of expected solution steps.

--- Problem ---
{problem}

--- Rubric steps ---
{steps}

Check each step for: wrong calculations or wrong results, wrong formulas, steps that do not follow from the problem,
and missing conditions (e.g. domain conditions) that make the final answer wrong. Ignore style, notation and wording.
Only report real mathematical problems you are confident about; if the rubric is correct, return an empty list.

Return JSON only. For each issue: `step_index` (the step number, or 0 if it concerns the rubric as a whole) and `message`:
ONE short sentence in VIETNAMESE explaining the problem and the correct value if known. Write math inline as $...$."""

rubric_check_schema = {
    "type": "object",
    "properties": {
        "issues": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"step_index": {"type": "integer"}, "message": {"type": "string"}},
                "required": ["step_index", "message"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["issues"],
    "additionalProperties": False,
}

@app.function(image=worker_image, timeout=120, secrets=secrets_list)
@modal.fastapi_endpoint(method="POST")
def check_rubric(task: RubricCheckTask, x_worker_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """
    Soát barem trước khi dùng để chấm: phát hiện ý tính sai / công thức sai.
    Chỉ cảnh báo cho giáo viên, không tự sửa barem.
    """
    check_worker_token(x_worker_token)
    try:
        api_key = os.getenv("OPENROUTER_API_KEY") or os.getenv("API_KEY")
        if not api_key:
            raise ValueError("Thiếu biến môi trường OPENROUTER_API_KEY trên server.")
        steps = "\n".join(
            f"Step {s.get('step_index', i + 1)} ({s.get('max_score', 0)} pts): {s.get('latex_content', '')}"
            for i, s in enumerate(task.rubric_steps)
        )
        prompt = RUBRIC_CHECK_PROMPT.format(problem=task.problem_description or "(không có đề bài)", steps=steps or "(trống)")
        model = os.getenv("OPENROUTER_MODEL", DEFAULT_MODEL)
        result = call_openrouter(prompt, rubric_check_schema, api_key, model=model)
        issues = [
            {"step_index": int(it.get("step_index", 0) or 0), "message": " ".join(str(it.get("message", "")).split())}
            for it in (result.get("issues") or [])
            if str(it.get("message", "")).strip()
        ]
        print(f"[Rubric check] {len(issues)} vấn đề")
        return {"status": "success", "issues": issues}
    except Exception as e:
        print(f"[Rubric check] ❌ {e}")
        return {"status": "error", "error_message": str(e), "issues": []}

@app.local_entrypoint()
def main():
    print("Sẵn sàng deploy AI Worker. Hãy chạy lệnh:")
    print("modal deploy ai-worker/modal_worker.py")

def grading_prompt(teacher_barem, student_solution, problem_description):
    # Chuyển teacher_barem dạng list thành chuỗi JSON đẹp để đưa vào prompt
    str_teacher_barem = json.dumps(teacher_barem, ensure_ascii=False, indent=2)
    
    GRADING_PROMPT = f"""You are an expert Math Grader using a structured evaluation approach.
You are provided with:
1. "Problem Description": The original math question.
2. "Teacher Barem": A list of standard solution steps from the teacher. Each step starts with an ID (e.g., "T1:", "T2:").
3. "Student Solution": The full, raw text of the student's submitted answer.

Task: Iterate through EACH step in the "Teacher Barem". For every teacher step, search the "Student Solution" to find if the student has fulfilled that specific step's requirement. Evaluate the student's work based on the "Problem Description" and the teacher's steps.

1. Check Existence: If the student completely skipped the logic/calculation required by a specific teacher step, mark `is_correct: false` (Reason: "Bài làm thiếu bước này.").

2. Check Correctness: If the student's solution contains work corresponding to the teacher step, verify if the content accurately satisfies the mathematical requirement. Apply the following rules STRICTLY:

   A. Mathematical Terminology (Equivalent vs. Distinct):
      - ALLOW: Synonyms or alternative terms that have the EXACT same mathematical definition. 
        (e.g., "Slope" vs. "Gradient", "GCD" vs. "HCF", "Roots" vs. "Solutions"). Mark `is_correct: true` for these cases.
      - REJECT: Terms that refer to fundamentally distinct concepts, even if related. 
        (e.g., "Direction Ratios" is NOT "Direction Cosines"; "Permutation" is NOT "Combination"; "Average" is NOT "Median"). Mark `is_correct: false` if the student swaps these specific terms.

   B. Variable Usage Context:
      - Case 1: Specific Entities (Strict). If variables represent specific physical quantities (e.g., "Let v be velocity") or specific geometric labels defined in the Problem Description (e.g., "Triangle ABC"), the student MUST use these exact variables. Changing specific entities (e.g., ABC -> XYZ) is incorrect.
      - Case 2: Dummy Variables & Functional Notation (Flexible). If the variable is merely a placeholder for a function's argument (Dummy Variable) or a generic unknown in an equation (e.g., f(x) vs f(t)), variable substitution is ALLOWED provided the logic remains consistent.

   C. Logic and Calculation:
      - Verify the calculation steps are error-free.
      - Ensure the logic flows correctly according to the teacher's method.
      - Mark `is_correct: true` ONLY if logic, calculations, and rules A & B are satisfied.

3. Teacher review flag `rubric_issue` (MANDATORY field, usually ""):
   - Still decide `is_correct` strictly against the Teacher Barem as described above.
   - BUT if (a) the teacher step itself looks mathematically wrong for this problem, or (b) the student reached a mathematically
     correct result for this step by a different valid method or form that the barem does not anticipate, describe it briefly
     in `rubric_issue` (in Vietnamese, one sentence) so the teacher can review it. Example: "Barem ghi $x_2=4$ nhưng nghiệm đúng
     của phương trình là $x_2=3$; bài làm đúng về mặt toán học."
   - Otherwise set `rubric_issue` to an empty string "". Never use it for ordinary student mistakes.
   - Keep rubric problems OUT of `reasoning`: `reasoning` is shown to the student, so it must only describe the student's
     own work (never say the barem is wrong there).

4. Language and style of `reasoning` (MANDATORY):
   - Write every `reasoning` in VIETNAMESE, addressed to the student, even if the problem or the solution is in English.
   - Write it as ONE short paragraph of 1-3 sentences: no line breaks, no bullet points, no headings.
   - Say concretely what is right or what is wrong (e.g. which value or which transformation is incorrect). Write math inline as $...$.
   - Do not mention region labels such as [B1], [B2] in `reasoning`.

Output ONLY a valid JSON object containing the `step_evaluations` array and nothing else.

--- FEW-SHOT EXAMPLES (Study these carefully) ---

Example 1: Dummy Variable Substitution (Allowed - Rule B, Case 2)
Input Problem: "Let f(x) = x^2 + 1, g(x) = 2x - 1. Find f(x) + g(x)."
Teacher Barem: 
[
  "T1: Add the two functions: (f+g)(x) = x^2 + 2x"
]
Student Solution: "First, I define the sum. (f+g)(t) = t^2 + 2t."
Example Output:
{{
  "step_evaluations": [
    {{
        "teacher_step_id": "T1",
        "is_correct": true,
        "reasoning": "Đúng. Bài làm cộng hai hàm số chính xác và dùng biến $t$ thay cho $x$, điều này hoàn toàn tương đương vì $t$ chỉ là biến hình thức.",
        "rubric_issue": ""
    }}
  ]
}}

Example 2: Incorrect Terminology (Rejected - Rule A) & Missing Step
Input Problem: "Find the direction cosines of the line."
Teacher Barem: 
[
  "T1: The formula for direction cosines requires finding the magnitude first.",
  "T2: The direction cosines are l, m, n..."
]
Student Solution: "The direction ratios are a, b, c..."
Example Output:
{{
  "step_evaluations": [
    {{
        "teacher_step_id": "T1",
        "is_correct": false,
        "reasoning": "Bài làm thiếu bước này: chưa tính độ dài của vectơ chỉ phương.",
        "rubric_issue": ""
    }},
    {{
        "teacher_step_id": "T2",
        "is_correct": false,
        "reasoning": "Sai khái niệm: bài làm tính các tỉ số chỉ phương, trong khi đề bài yêu cầu tính các cosin chỉ phương.",
        "rubric_issue": ""
    }}
  ]
}}

Example 3: Specific Entity Error (Strict Variable - Rule B, Case 1)
Input Problem: "In triangle ABC, angle A is 90 degrees."
Teacher Barem: 
[
  "T1: In triangle ABC, apply Pythagorean theorem..."
]
Student Solution: "In triangle PQR, apply Pythagorean theorem..."
Example Output:
{{
  "step_evaluations": [
    {{
        "teacher_step_id": "T1",
        "is_correct": false,
        "reasoning": "Sai tên đối tượng: đề bài cho tam giác $ABC$ nhưng bài làm tự đổi thành tam giác $PQR$.",
        "rubric_issue": ""
    }}
  ]
}}
--- END OF EXAMPLES ---

Now process the real data below.

--- Problem Description ---
{problem_description}

--- Teacher Barem ---
{str_teacher_barem}

--- Student Solution ---
{student_solution}
"""
    return GRADING_PROMPT

json_schema = {
    "type": "object",
    "properties": {
        "step_evaluations": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "teacher_step_id": {
                        "type": "string"
                    },
                    "is_correct": {
                        "type": "boolean"
                    },
                    "reasoning": {
                        "type": "string"
                    },
                    "rubric_issue": {
                        "type": "string"
                    }
                },
                "required": [
                    "teacher_step_id",
                    "is_correct",
                    "reasoning",
                    "rubric_issue"
                ],
                "additionalProperties": False
            }
        }
    },
    "required": ["step_evaluations"],
    "additionalProperties": False
}