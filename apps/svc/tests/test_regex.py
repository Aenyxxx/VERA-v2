import pytest

from app.extractors.regex import (
    extract_email, extract_phone_number, extract_birthdate, extract_age,
    extract_gender, extract_height, extract_name, extract_city,
    extract_province, extract_location, extract_regex_entities,
)

def test_extract_email():
    assert extract_email("Contact: john.delacruz@gmail.com") == "john.delacruz@gmail.com"

def test_extract_email_ignores_emails_after_header():
    text = (
        "Juan Cruz\nEmail: juan@example.com\n"
        "Work Experience\nAcme Corp, hr@acme.com\n"
        "References\nMaria Lopez, maria@ref.com"
    )
    assert extract_email(text) == "juan@example.com"

def test_extract_email_missing_is_empty_string():
    assert extract_email("Juan Cruz\nSoftware Engineer") == ""

def test_extract_phone_number():
    assert extract_phone_number("Contact: +63 917 123 4567") == "+63 917 123 4567"

def test_extract_phone_number_with_hyphens():
    assert extract_phone_number("Mobile: 0917-123-4567") == "0917-123-4567"

def test_phone_not_matched_inside_longer_digit_string():
    assert extract_phone_number("Ref no: 1209171234567890") == ""

def test_extract_age():
    assert extract_age("Juan Cruz\nAge: 24") == "24"

def test_age_requires_label():
    assert extract_age("Juan Cruz\nManaged a team of 25 people") == ""

def test_date_without_birthdate_label_is_not_birthdate():
    assert extract_birthdate("Employment Period: 2022 - 2025") == ""

def test_gender_without_field_label_is_not_extracted():
    assert extract_gender("The candidate worked with male and female employees.") == ""

def test_extract_height_centimeters():
    assert extract_height("Height: 175 cm") == "175 cm"

def test_extract_height_feet_inches():
    assert extract_height('Height: 5\'8"') == '5\'8"'

def test_height_without_height_label():
    assert extract_height("The applicant is 5'8\" tall.") == ""

def test_extract_regex_entities_full_resume():
    text = (
        "Juan Dela Cruz Jr.\n"
        "Email: juan@example.com\n"
        "Phone: +63 917 123 4567\n"
        "Date of Birth: July 10, 2002\n"
        "Age: 24\n"
        "Gender: Male\n"
        "Height: 175 cm\n"
        "City: Angeles City\n"
        "Province: Pampanga\n"
        "Experience\n"
        "Software Engineer, 2022 - 2025"
    )
    assert extract_regex_entities(text) == {
        "first_name": "Juan",
        "middle_name": "",
        "last_name": "Dela Cruz",
        "suffix": "Jr.",
        "email": "juan@example.com",
        "phone_number": "+63 917 123 4567",
        "birth_date": "July 10, 2002",
        "age": "24",
        "gender": "Male",
        "height": "175 cm",
        "address_line": "",
        "barangay": "",                                  # item 83
        "city": "Angeles City",
        "province": "Pampanga",
        "zip_code": "",                                  # item 83
    }


def test_extract_regex_entities_empty_text():
    result = extract_regex_entities("")
    assert result == {key: "" for key in result}
    assert len(result) == 15                             # item 83: + barangay, zip_code

def test_extract_age_value_on_next_line():
    assert extract_age("MARIA CRUZ\nPERSONAL DETAILS\nAge:\n28 years old") == "28"


def test_extract_age_same_line():
    assert extract_age("Juan Cruz\nAge: 24") == "24"


def test_extract_gender_value_on_next_line():
    assert extract_gender("Gender:\nFemale") == "Female"


def test_extract_location_ignores_leading_emoji():
    text = "MARIA CRUZ\n📍 Mandaluyong City, Metro Manila"
    assert extract_location(text) == {
        "address_line": "", "barangay": "", "city": "Mandaluyong City", "province": "Metro Manila", "zip_code": "",
    }


def test_extract_location_address_line_before_city():
    text = "JUAN DELA CRUZ\nBlk 5 Lot 3, Brgy. San Jose, Baliuag, Bulacan\nEXPERIENCE\nCashier"
    assert extract_location(text) == {
        "address_line": "Blk 5 Lot 3",                   # item 83: the barangay has its own field (decision 46)
        "barangay": "San Jose",
        "city": "Baliuag",
        "province": "Bulacan",
        "zip_code": "",
    }


def test_extract_location_labeled_address_with_street_only():
    text = "MARIA CRUZ\nAddress: 123 Rizal St., Brgy. Poblacion, Bulacan"
    result = extract_location(text)
    assert result["province"] == "Bulacan"
    assert result["city"] == ""
    assert result["address_line"] == "123 Rizal St"     # item 83: the barangay has its own field
    assert result["barangay"] == "Poblacion"


def test_extract_location_labeled_city_without_province():
    text = "ANA REYES\nAddress: 45 Mabini St., Quezon City"
    assert extract_location(text) == {
        "address_line": "45 Mabini St", "barangay": "", "city": "Quezon City", "province": "", "zip_code": "",
    }


# ------------------------------------------------------------------ item 83: phones
@pytest.mark.parametrize(
    "line, phone",
    [
        ("Mobile: +63-918-222-3344", "+63-918-222-3344"),
        ("Mobile: +63 (917) 123 4567", "+63 (917) 123 4567"),
        ("Mobile: (0917) 123 4567", "(0917) 123 4567"),
        ("Mobile: 0917.123.4567", "0917-123-4567"),        # dots become hyphens (the form refuses dots)
        ("Mobile: 0917 1234 567", "0917 1234 567"),
        ("Mobile: 09171234567", "09171234567"),
        ("Mobile: 639171234567", "639171234567"),
        ("Tel: (02) 8123-4567", "(02) 8123-4567"),         # landlines
        ("Telephone: (044) 791-2345", "(044) 791-2345"),
        ("Tel: 044 791 2345", "044 791 2345"),
        ("Tel: 02-8123-4567", "02-8123-4567"),
    ],
)
def test_extract_phone_number_ph_formats(line, phone):
    assert extract_phone_number("Ana Cruz\n" + line) == phone


def test_a_mobile_wins_over_a_landline():
    assert extract_phone_number("Ana Cruz\nTel: (02) 8123-4567\nMobile: 0918 765 4321") == "0918 765 4321"


def test_a_landline_in_the_header_wins_over_a_mobile_after_it():
    text = "Ana Cruz\nTel: (044) 791-2345\nEXPERIENCE\nCashier, store hotline 0917 000 1111"
    assert extract_phone_number(text) == "(044) 791-2345"


# Government ID numbers (owner, Dec 16): never a phone, alone, after their label or beside a real mobile.
ID_NUMBERS = [
    ("SSS No.:", "34-1234567-8"),
    ("TIN:", "123-456-789-000"),
    ("PhilHealth No.:", "12-345678901-2"),
    ("Pag-IBIG No.:", "1234-5678-9012"),
]


@pytest.mark.parametrize("label, number", ID_NUMBERS)
def test_a_government_id_alone_is_not_a_phone(label, number):
    assert extract_phone_number("Ana Cruz\n" + number) == ""


@pytest.mark.parametrize("label, number", ID_NUMBERS)
def test_a_government_id_after_its_label_is_not_a_phone(label, number):
    assert extract_phone_number(f"Ana Cruz\n{label} {number}") == ""


@pytest.mark.parametrize("label, number", ID_NUMBERS)
def test_a_mobile_beside_a_government_id_wins(label, number):
    assert extract_phone_number(f"Ana Cruz\n{label} {number} | Mobile: 0917 123 4567") == "0917 123 4567"
    assert extract_phone_number(f"Ana Cruz\nMobile: 0917 123 4567 / {label} {number}") == "0917 123 4567"


def test_an_sss_number_starting_with_zero_is_not_a_landline():
    assert extract_phone_number("Ana Cruz\n03-1234567-8") == ""          # SSS shape 2-7-1
    assert extract_phone_number("Ana Cruz\nSSS: 03-1234567-8") == ""


def test_a_phone_shaped_number_after_an_id_label_is_not_a_phone():
    assert extract_phone_number("Ana Cruz\nID No.: 0912 345 6789") == ""


# ------------------------------------------------------------------ item 83: names
@pytest.mark.parametrize(
    "text, first, middle, last, suffix",
    [
        ("JUAN MIGUEL P. DELA CRUZ JR.", "Juan Miguel", "P.", "Dela Cruz", "Jr."),     # initial splits; Title Case
        ("Ma. Cristina R. Villanueva", "Ma. Cristina", "R.", "Villanueva", ""),
        ("MA. CRISTINA VILLANUEVA", "Ma. Cristina", "", "Villanueva", ""),
        ("Kristine Joy M. Mendoza-Ramos", "Kristine Joy", "M.", "Mendoza-Ramos", ""),
        ("ANNE-MARIE O'BRIEN", "Anne-Marie", "", "O'Brien", ""),
        ("Juan DELA CRUZ", "Juan", "", "Dela Cruz", ""),                               # only the ALL-CAPS words
        ("Juan Santos Dela Cruz", "Juan", "Santos", "Dela Cruz", ""),                  # unchanged rule
        ("Juan p de los Santos III", "Juan", "P.", "de los Santos", "III"),
        ("Name: SANTOS, Pedro Jose B.", "Pedro Jose", "B.", "Santos", ""),             # surname first
        ("Dela Cruz, Juan Santos", "Juan", "Santos", "Dela Cruz", ""),
        ("Juan Dela Cruz, Jr.", "Juan", "", "Dela Cruz", "Jr."),                       # a suffix comma is not surname-first
        ("Name:\nJuan Dela Cruz", "Juan", "", "Dela Cruz", ""),                        # label alone, value below
        ("RAMON\nDE GUZMAN III", "Ramon", "", "De Guzman", "III"),                     # name on two lines
    ],
)
def test_extract_name_ph_forms(text, first, middle, last, suffix):
    assert extract_name(text) == {"first_name": first, "middle_name": middle, "last_name": last, "suffix": suffix}


@pytest.mark.parametrize(
    "text, first, middle, last, suffix",
    [
        # "Ma." joins the next given name after a surname and a comma, even with only two given words
        ("Villanueva, Ma. Cristina", "Ma. Cristina", "", "Villanueva", ""),
        ("VILLANUEVA, MA. CRISTINA R.", "Ma. Cristina", "R.", "Villanueva", ""),
        ("Ma. Villanueva", "Ma.", "", "Villanueva", ""),                                # a whole name still needs 3 words
        # post-nominal letters after a comma are dropped (a fixed list)
        ("Maria Santos, RN", "Maria", "", "Santos", ""),
        ("JUAN P. DELA CRUZ, LPT", "Juan", "P.", "Dela Cruz", ""),
        ("Ana Reyes, RN, MAN", "Ana", "", "Reyes", ""),
        ("Ana Reyes, R.N.", "Ana", "", "Reyes", ""),
        ("Pedro Cruz, CPA, MBA", "Pedro", "", "Cruz", ""),
        ("SANTOS, ANA", "Ana", "", "Santos", ""),                                       # not a post-nominal
        ("Juan Dela Cruz, Jr.", "Juan", "", "Dela Cruz", "Jr."),
        ("Juan Dela Cruz, Jr., RN", "Juan", "", "Dela Cruz", "Jr."),
        # leading titles are dropped, with or without the dot, any case
        ("Engr. Juan P. Dela Cruz", "Juan", "P.", "Dela Cruz", ""),
        ("ATTY. MARIA SANTOS", "Maria", "", "Santos", ""),
        ("Dr. Ana Reyes, RN", "Ana", "", "Reyes", ""),
        ("dr Ana Reyes", "Ana", "", "Reyes", ""),
        ("Arch Ramon De Guzman", "Ramon", "", "De Guzman", ""),
        ("Prof. Pedro Santos", "Pedro", "", "Santos", ""),
        ("Mr. Carlo Bautista", "Carlo", "", "Bautista", ""),
        ("Mrs. Ana Reyes", "Ana", "", "Reyes", ""),
        ("MS. ANA REYES", "Ana", "", "Reyes", ""),
        ("Hon. Juan Dela Cruz", "Juan", "", "Dela Cruz", ""),
        ("Name: Engr. Juan Dela Cruz, REE", "Juan", "", "Dela Cruz", ""),
        ("Drew Santos", "Drew", "", "Santos", ""),                                       # "Dr" only as a whole word
    ],
)
def test_extract_name_ma_post_nominals_and_titles(text, first, middle, last, suffix):
    assert extract_name(text) == {"first_name": first, "middle_name": middle, "last_name": last, "suffix": suffix}


def test_extract_name_from_labelled_biodata_fields():
    same_line = "PERSONAL DATA\nLast Name: REYES\nFirst Name: ANA MARIE\nMiddle Name: LOPEZ\nName Extension: Jr."
    assert extract_name(same_line) == {"first_name": "Ana Marie", "middle_name": "Lopez", "last_name": "Reyes", "suffix": "Jr."}
    table = "RESUME\nSurname\nReyes\nGiven Name\nAna Marie\nMiddle Name\nDate of Birth\n05/01/1998"   # empty middle cell
    assert extract_name(table) == {"first_name": "Ana Marie", "middle_name": "", "last_name": "Reyes", "suffix": ""}


@pytest.mark.parametrize("title", ["RESUME", "Résumé", "RÉSUMÉ", "CURRICULUM VITAE", "BIO-DATA", "BIODATA", "PERSONAL DATA SHEET"])
def test_a_document_title_above_the_name_is_skipped(title):
    assert extract_name(f"{title}\nJuan Dela Cruz\nEmail: juan@example.com") == {
        "first_name": "Juan", "middle_name": "", "last_name": "Dela Cruz", "suffix": ""}


@pytest.mark.parametrize("address", ["Angeles City, Pampanga", "Brgy. San Jose, Angeles City", "Pampanga 2009", "Quezon City"])
def test_an_address_line_is_never_the_name(address):
    juan = {"first_name": "Juan", "middle_name": "", "last_name": "Dela Cruz", "suffix": ""}
    assert extract_name(f"{address}\nJuan Dela Cruz") == juan                      # above the name
    assert extract_name(f"Juan Dela Cruz\n{address}") == juan                      # below it
    assert extract_name(f"RAMON\n{address}") == {"first_name": "Ramon", "middle_name": "", "last_name": "", "suffix": ""}


@pytest.mark.parametrize("next_line", ["CASHIER", "OBJECTIVE", "SALES ASSOCIATE"])
def test_the_two_line_join_never_takes_a_job_title_or_heading(next_line):
    assert extract_name(f"RAMON\n{next_line}") == {"first_name": "Ramon", "middle_name": "", "last_name": "", "suffix": ""}


def test_the_two_line_join_takes_a_three_word_surname_but_never_a_whole_name():
    assert extract_name("RAMON\nDE LOS SANTOS") == {"first_name": "Ramon", "middle_name": "", "last_name": "De Los Santos", "suffix": ""}
    # Known limit: a lone municipality line above the name reads as a one-word name (the svc has no city list), but
    # the name below it is never merged into it.
    assert extract_name("Mabalacat\nJuan Dela Cruz") == {"first_name": "Mabalacat", "middle_name": "", "last_name": "", "suffix": ""}


def test_label_lines_are_never_the_name():
    text = "Birthday: November 23, 1999\nGender: Female\nKristine Joy M. Mendoza-Ramos"
    assert extract_name(text)["last_name"] == "Mendoza-Ramos"


# ------------------------------------------------------------------ item 83 Part B: real-world layouts
def test_a_label_alone_without_its_colon_is_never_the_name():
    # OCR of a biodata in two columns reads every label first: "Birthday" / "Sex" were read as the name
    text = "Birthday\nSex\nHeight\nMobile No.\nRosalie B. Garcia"
    assert extract_name(text) == {"first_name": "Rosalie", "middle_name": "B.", "last_name": "Garcia", "suffix": ""}


@pytest.mark.parametrize("heading", ["ABOUT ME", "About me:", "About", "Hello!", "HI", "Contact me", "Get in touch",
                                     "Personal summary", "CAREER HISTORY", "Profile Summary", "Career objective"])
def test_template_headings_above_the_name_are_skipped(heading):
    assert extract_name(f"{heading}\nJuan Dela Cruz") == {"first_name": "Juan", "middle_name": "", "last_name": "Dela Cruz", "suffix": ""}


@pytest.mark.parametrize(
    "line, phone",
    [
        ("(+63) 917 123 4567", "(+63) 917 123 4567"),
        ("(+63) 9171234567", "(+63) 9171234567"),
        ("(63) 917-123-4567", "(63) 917-123-4567"),
        ("Mobile: (+63)917 123 4567", "(+63)917 123 4567"),
    ],
)
def test_a_mobile_with_the_country_code_in_brackets(line, phone):
    assert extract_phone_number("Ana Cruz\n" + line) == phone


@pytest.mark.parametrize("next_line", ["BAGGER", "PROMODISER", "RECEPTIONIST", "UTILITY"])
def test_the_two_line_join_never_takes_the_new_job_words(next_line):
    assert extract_name(f"RAMON\n{next_line}") == {"first_name": "Ramon", "middle_name": "", "last_name": "", "suffix": ""}


# ------------------------------------------------------------------ item 83: birth date, gender, height
@pytest.mark.parametrize(
    "line, raw",
    [
        ("Birth Date: January 5,1998", "January 5,1998"),
        ("Birthday: January 5th, 1998", "January 5th, 1998"),
        ("Born: 5-Jan-1998", "5-Jan-1998"),
        ("Born on 5th of January 1998", "5th of January 1998"),
        ("DOB: 1998-01-05", "1998-01-05"),
        ("Date of Birth (mm/dd/yyyy): 05/01/1998", "05/01/1998"),
    ],
)
def test_extract_birthdate_more_forms(line, raw):
    assert extract_birthdate(line) == raw


@pytest.mark.parametrize("line, value", [("Sex: M", "M"), ("Sex: F", "F"), ("Sex : Female", "Female"), ("Gender: Fresh graduate", "")])
def test_extract_gender_letters(line, value):
    assert extract_gender(line) == value


@pytest.mark.parametrize("line, value", [("Height: 5'9''", "5'9''"), ("Height: 5’3”", "5’3”"), ("Height: 5 ft 9 in", "5 ft 9 in")])
def test_extract_height_other_marks(line, value):
    assert extract_height(line) == value


# ------------------------------------------------------------------ item 83: addresses
def _location(address_line="", barangay="", city="", province="", zip_code=""):
    return {"address_line": address_line, "barangay": barangay, "city": city, "province": province, "zip_code": zip_code}


@pytest.mark.parametrize(
    "text, expected",
    [
        ("JUAN\nBlk 12 Lot 7, Brgy. San Isidro, Angeles City, Pampanga 2009",
         _location("Blk 12 Lot 7", "San Isidro", "Angeles City", "Pampanga", "2009")),              # ZIP after the province
        ("Ana Cruz\n45 Mabini St., Malolos City, Bulacan, 3000, Philippines",
         _location("45 Mabini St", "", "Malolos City", "Bulacan", "3000")),
        ("RESUME\nPresent Address\n45 Mabini St., Brgy. Poblacion, Malolos City, Bulacan 3000\nMobile No.\n0918-765-4321",
         _location("45 Mabini St", "Poblacion", "Malolos City", "Bulacan", "3000")),                # table: label, then value
        ("RAMON\nAddress:\n21 Kalayaan Ave., Brgy. Pinyahan,\nQuezon City, Metro Manila 1100",
         _location("21 Kalayaan Ave", "Pinyahan", "Quezon City", "Metro Manila", "1100")),          # wrapped over two lines
        ("Pedro Santos\nPresent Address: 88 Rizal Ave., Brgy. Sabang, Baliuag, Bulacan",
         _location("88 Rizal Ave", "Sabang", "Baliuag", "Bulacan")),                                # the label never leaks
        ("Ana Cruz\nPermanent Address: Purok 2, Brgy. Sto. Rosario, Baliuag, Bulacan\nPresent Address: 5 Mabini St., Malolos City, Bulacan",
         _location("5 Mabini St", "", "Malolos City", "Bulacan")),                                  # present before permanent
        ("Ana Cruz\nAddress: 12 Rizal St., Brgy. Sabang, Baliuag, Bulacan Mobile: 0917 123 4567",
         _location("12 Rizal St", "Sabang", "Baliuag", "Bulacan")),                                 # cut at the contact label
        ("Ana Cruz\nPurok 3, Barangay Malabanias, Angeles City, Pampanga",
         _location("Purok 3", "Malabanias", "Angeles City", "Pampanga")),
        ("Ana Cruz\nLot 4, Phase 2, Bgy. Dolores, City of San Fernando, Pampanga",
         _location("Lot 4, Phase 2", "Dolores", "City of San Fernando", "Pampanga")),
        ("Carlo Bautista\nQuezon City", _location(city="Quezon City")),                             # a lone city line
        ("Ana Cruz\nSeeking a cashier job in Angeles City", _location()),                           # a sentence is not an address
        ("Ana Cruz\nAddress: 45 Mabini St., Malolos City, Bulacan\nZIP Code: 3000",
         _location("45 Mabini St", "", "Malolos City", "Bulacan", "3000")),                         # labelled ZIP
    ],
)
def test_extract_location_ph_forms(text, expected):
    assert extract_location(text) == expected


def test_extract_location_reads_a_personal_section_at_the_bottom():
    text = ("Juan Cruz\nEXPERIENCE\nCashier - Kabayan Mart, Mabalacat City, Pampanga\nEDUCATION\nHoly Angel University\n"
            "PERSONAL INFORMATION\nPlace of Birth: Tarlac City, Tarlac\nAddress: Purok 3, Brgy. Malabanias, Angeles City, Pampanga")
    assert extract_location(text) == _location("Purok 3", "Malabanias", "Angeles City", "Pampanga")


def test_extract_location_never_takes_the_place_of_birth():
    text = "Juan Cruz\nPERSONAL INFORMATION\nPlace of Birth: Tarlac City, Tarlac"
    assert extract_location(text) == _location()
