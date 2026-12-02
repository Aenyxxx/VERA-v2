"""Decision 43: the text-PDF resumes of the identity test (tests/test_text_pdf_identity.py).

tests/fixtures/text_pdf_golden.json holds what /extract returned for these PDFs BEFORE decision 43 changed the svc.
After the change a text PDF must give byte-identical text, sections, profile and years (and so identical scores).
Regenerate the snapshot only on purpose: python tests/text_pdf_fixtures.py (writes the fixture from the current code).
"""
import json
from pathlib import Path

import fitz

GOLDEN = Path(__file__).parent / "fixtures" / "text_pdf_golden.json"
COMPARED = ("pageCount", "rawText", "standardizedText", "sections", "skillsText", "experienceText",
            "yearsExperience", "profile", "warnings", "workHistory")  # workHistory: decision 45 (EXT-07), added to the snapshot

# docs/test-cases.md standard applicant (the lines of tests/test_extract_endpoint.py, with a closed date range: "Present"
# would make yearsExperience depend on the day the test runs)
ONE_COLUMN = [
    "JUAN DELA CRUZ",
    "Blk 5 Lot 3, Brgy. San Jose, Baliuag, Bulacan",
    "Email: juan@example.com",
    "Mobile: 0917-123-4567",
    "Date of Birth: July 10, 2002",
    "Gender: Male",
    "Height: 5'8\"",
    "EXPERIENCE",
    "Cashier - Kabayan Mart",
    "March 2022 - June 2025",
    "- Processed cash and cashless payments and issued receipts",
    "EDUCATION",
    "Baliuag National High School",
    "High School Graduate",
    "SKILLS",
    "Cash handling, POS system, MS Office",
]

# A two-column layout (column-aware reading order, EXT-01): header across the page, contact + skills on the left,
# experience + education on the right, and a second page.
TWO_COLUMN_LEFT = [
    "CONTACT",
    "Email: ana.reyes@example.com",
    "Mobile: 0918-765-4321",
    "Malolos, Bulacan",
    "SKILLS",
    "Customer service",
    "Stock counting",
    "Cash handling",
]
TWO_COLUMN_RIGHT = [
    "EXPERIENCE",
    "Store Crew - ClayGo",
    "June 2023 - May 2025",
    "- Stocked and arranged items on shelves",
    "- Assisted customers during busy hours",
    "Sales Clerk - Puregold",
    "January 2021 - April 2023",
    "- Counted stock and balanced the cash drawer",
    "EDUCATION",
    "Bulacan State University",
    "Bachelor of Science in Business Administration",
]
PAGE_TWO = ["REFERENCES", "Available upon request", "CERTIFICATIONS", "Food Safety Training, 2024"]


def one_column_pdf() -> bytes:
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_text((72, 72), "\n".join(ONE_COLUMN), fontsize=10)
    data = pdf.tobytes()
    pdf.close()
    return data


def two_column_pdf() -> bytes:
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_text((72, 60), "ANA REYES", fontsize=16)
    page.insert_text((72, 120), "\n".join(TWO_COLUMN_LEFT), fontsize=10)
    page.insert_text((320, 120), "\n".join(TWO_COLUMN_RIGHT), fontsize=10)
    second = pdf.new_page()
    second.insert_text((72, 72), "\n".join(PAGE_TWO), fontsize=10)
    data = pdf.tobytes()
    pdf.close()
    return data


RESUMES = {"one_column.pdf": one_column_pdf, "two_column.pdf": two_column_pdf}


def snapshot(client, headers) -> dict:
    """The compared fields of /extract for every resume above."""
    result = {}
    for name, build in RESUMES.items():
        response = client.post("/extract", files={"file": (name, build(), "application/pdf")}, headers=headers)
        assert response.status_code == 200, response.text
        body = response.json()
        result[name] = {key: body[key] for key in COMPARED}
    return result


if __name__ == "__main__":
    import os
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    os.environ["SVC_INTERNAL_KEY"] = "golden"
    from fastapi.testclient import TestClient

    from app.main import app

    GOLDEN.parent.mkdir(exist_ok=True)
    data = snapshot(TestClient(app), {"X-Internal-Key": "golden"})
    GOLDEN.write_text(json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {GOLDEN} ({', '.join(data)})")
