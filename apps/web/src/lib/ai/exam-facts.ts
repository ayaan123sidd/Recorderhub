/**
 * Checked reference facts about the exams and countries the institute's courses are for.
 * Counsellors' statements are compared with these and nothing else, because AI models were often
 * wrong or out of date about exam rules when asked directly.
 *
 * Read from the official pages below on 26 December 2026. Review them when a regulator changes its rules.
 * Only what the source says is written here; leave a rule out rather than guess it.
 */
export const FACTS_CHECKED_ON = '2026-12-26';

export interface ExamFact {
  /** Words that show a statement may be about this fact. Matched as whole words, in lower case. */
  words: string[];
  fact: string;
  source: string;
}

const UAE_RULES = 'https://www.doh.gov.ae/en/pqr';
const APC = 'https://www.pharmacycouncil.org.au/pharmacist/skills-assessment/knowledge-stream/';
const COURSES = 'https://academically.com/all-courses/';
const UAE_WORDS = ['dha', 'doh', 'haad', 'moh', 'mohap', 'dubai', 'abu dhabi', 'uae', 'emirates', 'sharjah'];

export const EXAM_FACTS: ExamFact[] = [
  // Pharmacists
  { words: ['opra', 'kaps', 'australia', 'australian'], fact: 'OPRA (Overseas Pharmacist Readiness Assessment) is the Australian Pharmacy Council exam for overseas pharmacists who want to work in Australia. It is the current exam and took over from the older KAPS exam; a KAPS pass already obtained is still accepted.', source: APC },
  { words: ['opra', 'kaps'], fact: 'OPRA needs a pharmacy degree from outside Australia, Canada, Ireland, New Zealand, the UK and the USA. The degree must be 4 years of full-time study if finished after 1 January 2006, or 3 years if finished before. A 4-year B.Pharm fits this length; a 2-year D.Pharm diploma does not.', source: APC },
  { words: ['opra', 'kaps', 'intern', 'internship'], fact: 'Passing OPRA does not give full registration by itself. It leads to provisional registration in Australia as an intern pharmacist, with supervised practice and further exams.', source: 'https://www.pharmacyboard.gov.au/Registration/Registration-Examination.aspx' },
  { words: ['opra', 'new zealand'], fact: 'The OPRA exam is also used for overseas pharmacists who want to work in New Zealand.', source: 'https://www.pharmacycouncil.org.au/pharmacist/skills-assessment/new-zealand-opra-exam/' },
  { words: ['fpgee', 'fpgec', 'naplex', 'usa', 'us', 'america', 'united states'], fact: 'FPGEE and NAPLEX are pharmacist exams for the USA. Foreign pharmacists first get FPGEC certification, which includes the FPGEE, and then take NAPLEX for a state licence.', source: 'https://nabp.pharmacy/programs/foreign-pharmacy/' },
  { words: ['fpgee', 'fpgec', 'naplex'], fact: 'For FPGEC/FPGEE, a pharmacy degree finished on or after 1 January 2003 must be from a program of at least 5 years. A 4-year degree is accepted only if finished before that date, so a recent 4-year B.Pharm is not eligible.', source: 'https://nabp.pharmacy/programs/foreign-pharmacy/' },
  { words: ['fpgee', 'fpgec'], fact: 'FPGEC applicants need a pharmacy licence or registration in the country of their education and an English test (TOEFL iBT, or OET for tests taken from 11 January 2027).', source: 'https://nabp.pharmacy/programs/foreign-pharmacy/' },
  { words: ['pebc', 'canada', 'canadian'], fact: 'PEBC exams are for pharmacists who want to work in Canada. A professional pharmacy degree that allows licensure as a pharmacist in the country of education is needed.', source: 'https://www.pebc.ca/pharmacists/document-evaluation/general-information/' },
  { words: ['pebc', 'evaluating exam', 'evaluating examination'], fact: 'The PEBC Evaluating Examination was held for the last time in October 2026. From January 2027 international pharmacy graduates go straight from document evaluation to the Qualifying Examination Part I (MCQ) and then Part II (OSCE).', source: 'https://pebc.ca/pharmacists/new_pathway/' },
  { words: ['pebc'], fact: 'PEBC itself does not ask for an English or French test, but the provincial pharmacy regulators in Canada do.', source: 'https://www.pebc.ca/pharmacists/document-evaluation/general-information/' },
  { words: ['tcqr', 'psi', 'ireland', 'irish'], fact: 'PSI is the pharmacy regulator of Ireland. TCQR is its route for pharmacists who qualified outside the EU/EEA. They must have finished their training in, and be eligible to practise in, the country where they qualified. An exam (MCQ and OSCE) is taken only if the qualification is not found equivalent.', source: 'https://www.psi.ie/registration/pharmacists/first-time-registration/qualification-obtained-outside-eu' },
  { words: ['ospap', 'gphc', 'uk', 'united kingdom', 'england', 'britain'], fact: 'OSPAP is a course for overseas pharmacists who want to register in the UK. It is not an exam for another country.', source: COURSES },
  { words: ['sple', 'saudi', 'scfhs', 'ksa'], fact: 'SPLE is the pharmacist licensing exam of Saudi Arabia, run by SCFHS. It needs a recognised B.Pharm or Pharm.D degree; people in their internship year or one year from graduation may also take it.', source: 'https://scfhs.org.sa/sites/default/files/2025-09/SPLE%20Applicant%20Guide.docx_.pdf' },
  { words: ['gpat', 'm.pharm', 'mpharm', 'm pharm'], fact: 'GPAT is an entrance exam in India for M.Pharm, run by NBEMS. B.Pharm graduates and final-year B.Pharm students can take it.', source: 'https://nbe.edu.in/IB/Information%20bulletin%20GPAT%202026.pdf' },
  { words: ['niper'], fact: 'NIPER JEE is an entrance exam in India for the NIPER institutes.', source: 'https://www.niper.gov.in/niperjee2026/include/Masters_Brochure.pdf' },
  // United Arab Emirates, all professions
  { words: UAE_WORDS, fact: 'DHA is the health authority of Dubai, DOH (earlier called HAAD) of Abu Dhabi, and MOHAP/MOH is the UAE health ministry. They share one set of qualification rules (PQR). Their licences are for the UAE, not for other Gulf countries.', source: UAE_RULES },
  { words: UAE_WORDS, fact: 'UAE pharmacist licence (DHA, DOH, MOHAP): B.Pharm (BSc in Pharmacy) or Pharm.D is needed and no work experience is required, provided there is no long gap in practice.', source: UAE_RULES },
  { words: UAE_WORDS, fact: 'UAE pharmacy technician licence (DHA, DOH, MOHAP): a pharmacy diploma of at least 2 years and 2 years of experience are needed. A diploma alone does not give a pharmacist licence.', source: UAE_RULES },
  { words: UAE_WORDS, fact: 'UAE physiotherapist licence (DHA, DOH, MOHAP): a bachelor degree in physiotherapy and 2 years of experience after it are needed.', source: UAE_RULES },
  { words: UAE_WORDS, fact: 'UAE general practitioner (doctor) licence: MBBS or equivalent, a completed internship and 2 years of clinical experience are needed. UAE general dentist licence: a 5-year dental degree (BDS or equivalent), a completed internship and 2 years of clinical experience are needed. Graduates of UAE universities have exemptions.', source: UAE_RULES },
  { words: UAE_WORDS, fact: 'UAE registered nurse licence (DHA, DOH, MOHAP): a bachelor degree in nursing is needed and no work experience is required, provided there is no long gap in practice.', source: UAE_RULES },
  // Doctors
  { words: ['amc', 'australia', 'australian'], fact: 'The AMC exams (AMC MCQ, also called AMC 1 or Part 1, then AMC Clinical, also called AMC 2 or Part 2) are for overseas doctors who want to work in Australia. A medical degree from a school in the World Directory of Medical Schools is needed. The Clinical exam can be taken only after passing the MCQ exam.', source: 'https://www.amc.org.au/pathways/standard-pathway/amc-assessments/mcq-examination/' },
  { words: ['nzrex', 'new zealand'], fact: 'NZREX Clinical is for overseas doctors who want to work in New Zealand. It needs a recognised medical degree, IELTS or OET, and one of PLAB 1, AMC MCQ (also called AMC 1 or Part 1), MCCQE Part I or USMLE Steps 1 and 2 passed in the last 5 years. Experience is recommended but not required.', source: 'https://www.mcnz.org.nz/registration/getting-registered/registration-exam-nzrex/' },
  { words: ['usmle', 'usa', 'us', 'america', 'united states'], fact: 'USMLE is the licensing exam for doctors in the USA. Medical students and graduates of an eligible medical school can take Step 1.', source: 'https://www.usmle.org/bulletin-information/eligibility' },
  { words: ['plab', 'mla', 'uk', 'united kingdom', 'england', 'britain'], fact: 'PLAB is for overseas doctors who want to work in the UK. It has not been stopped: international doctors still take PLAB 1 and PLAB 2, which now follow the MLA requirements.', source: 'https://www.gmc-uk.org/education/medical-licensing-assessment/plab-and-the-mla' },
  { words: ['smle', 'saudi', 'ksa'], fact: 'SMLE is the licensing exam for doctors in Saudi Arabia, run by SCFHS.', source: 'https://scfhs.org.sa/en/node/1991' },
  { words: ['fmge', 'neet pg'], fact: 'FMGE is a screening test in India for people with a foreign medical degree, and NEET PG is an Indian entrance exam for postgraduate medicine. Both are run by NBEMS.', source: 'https://nbe.edu.in/' },
  // Dentists, physiotherapists, nurses
  { words: ['adc', 'dentist', 'dental'], fact: 'The ADC exams (written and practical) are for overseas dentists who want to work in Australia. A dental degree of at least 4 years is needed. ADC asks for no English test, but registration with the Dental Board of Australia does.', source: 'https://www.adc.org.au/internationally-qualified-dental-practitioners/dentists/initial-assessment/' },
  { words: ['sdle'], fact: 'SDLE is the licensing exam for dentists in Saudi Arabia, run by SCFHS.', source: 'https://scfhs.org.sa/en/node/1991' },
  { words: ['apc', 'apep', 'physio', 'physiotherapist', 'physiotherapy'], fact: 'APEP is the Australian Physiotherapy Council pathway for overseas physiotherapists who want to work in Australia. It needs a physiotherapy qualification of at least diploma level and unrestricted registration or the legal right to practise in the home country.', source: 'https://physiocouncil.com.au/international-physiotherapists/australian-physiotherapy-entry-pathway/eligibility-assessment' },
  { words: ['hcpc', 'physio', 'physiotherapist', 'physiotherapy'], fact: 'Physiotherapists who want to work in the UK register with the HCPC by application, with proof of English.', source: 'https://www.hcpc-uk.org/registration/getting-on-the-register/international-applications/' },
  { words: ['nclex', 'nurse', 'nurses', 'nursing'], fact: 'NCLEX-RN is the nursing exam used for the USA, Canada and Australia. For Australia a nursing qualification comparable to a bachelor degree is needed for registered nurses.', source: 'https://www.nursingmidwiferyboard.gov.au/Accreditation/IQNM/Before-you-apply/Meeting-the-registration-requirements.aspx' },
  // Several professions
  { words: ['english', 'ielts', 'oet', 'pte', 'toefl', 'australia', 'australian'], fact: 'Health professionals need to meet an English standard to register in Australia. IELTS Academic, OET, PTE Academic, TOEFL iBT and Cambridge C1/C2 are accepted, and results are valid for 2 years.', source: 'https://www.ahpra.gov.au/Registration/Registration-Standards/English-language-skills/Accepted-English-language-tests' },
  { words: ['qchp', 'qatar', 'nhra', 'bahrain', 'bple', 'bdle', 'omsb', 'oman', 'kuwait', 'kmle', 'kdle'], fact: 'QCHP is for Qatar, NHRA (BPLE, BMLE, BDLE) for Bahrain, OMSB for Oman, and KMLE and KDLE for Kuwait.', source: COURSES },
];

/** The facts that could be about any of these statements. */
export function factsFor(statements: string[]): ExamFact[] {
  const text = ` ${statements.join(' ').toLowerCase().replace(/[^a-z0-9.]+/g, ' ')} `.replace(/\. /g, ' ');
  return EXAM_FACTS.filter((f) => f.words.some((word) => text.includes(` ${word} `)));
}
