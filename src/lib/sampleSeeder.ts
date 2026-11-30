import {
  clearAllProductsAndSlides,
  getAllProducts,
  getSeedFlag,
  markSeededOnce,
  saveProduct,
  saveSlidesBatch,
} from '../db/localDb';
import { createThumbnailFromCanvas } from './mediaImporter';
import type { ProductRecord, SlideRecord, SlideSourceType } from '../types/pharma';

interface SeedSlideSpec {
  title: string;
  chapterLabel: string;
  headline: string;
  subheadline: string;
  sourceType: SlideSourceType;
  originalFileName: string;
  accentHex: string;
  secondaryHex: string;
  keyMetric?: { value: string; unit: string; caption: string };
  bullets: string[];
  chartType?: 'bar' | 'curve' | 'mechanism' | 'dosage' | 'summary';
  chartData?: { label: string; value: number; highlight?: boolean }[];
  footnote: string;
}

interface SeedProductSpec {
  product: Omit<ProductRecord, 'createdAt' | 'updatedAt'>;
  slides: SeedSlideSpec[];
}

const SEED_CATALOG: SeedProductSpec[] = [
  {
    product: {
      id: 'prod_nysovia_60k',
      name: 'NYSOVIA 60K',
      molecule: 'Cholecalciferol (Vitamin D3) 60,000 IU Softgel Capsules',
      therapeuticClass: 'Vitamin D3 Supplement · Nano-Micellar Lipid Matrix',
      summary:
        'High-bioavailability weekly Cholecalciferol 60,000 IU softgel formulated in a pharmaceutical-grade lipid carrier for rapid serum 25(OH)D restoration across osteometabolic, endocrine, and maternal care.',
      specialtyIds: ['CP', 'ENDO', 'GYN', 'GP'],
      prescribingInfo: {
        indications:
          'Treatment and prevention of Vitamin D3 deficiency states, osteomalacia, adjunctive osteoporosis management, secondary hyperparathyroidism, and maternal Vitamin D insufficiency.',
        dosage:
          'Therapeutic loading: 1 softgel (60,000 IU) once weekly for 8 weeks, preferably with a principal meal. Maintenance: 1 softgel once monthly or as directed by the physician.',
        contraindications:
          'Hypercalcemia, hypervitaminosis D, nephrolithiasis with hypercalciuria, severe renal osteodystrophy with hyperphosphatemia, or known hypersensitivity to cholecalciferol.',
        adverseEvents:
          'Well tolerated at recommended dosing. Rare manifestations of excess intake include mild gastrointestinal discomfort, hypercalciuria, or elevated serum calcium in susceptible patients.',
        storage:
          'Store below 25°C in a dry place protected from direct light and moisture. Keep out of reach of children.',
      },
    },
    slides: [
      {
        title: 'Product Introduction',
        chapterLabel: '01 · Product Introduction',
        headline: 'NYSOVIA 60K',
        subheadline: 'Cholecalciferol 60,000 IU in Lipid-Solubilized Softgel Capsules',
        sourceType: 'clinical-deck',
        originalFileName: '01_nysovia_intro.png',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '60,000',
          unit: 'IU / Softgel',
          caption: 'Weekly loading protocol for rapid 25(OH)D normalization',
        },
        bullets: [
          'Engineered in a pre-solubilized lipid matrix for consistent absorption independent of dietary fat variability.',
          'Addresses widespread sub-clinical Vitamin D3 insufficiency (<20 ng/mL) in outpatient practice.',
          'Once-weekly patient-friendly softgel improves 8-week therapy completion rates.',
        ],
        chartType: 'summary',
        footnote: 'For the use of a Registered Medical Practitioner only · NYSUS Pharma Detailing',
      },
      {
        title: 'Product Composition',
        chapterLabel: '02 · Product Composition',
        headline: 'Pharmaceutical-Grade Formulation Architecture',
        subheadline: 'Pure Cholecalciferol IP 60,000 IU suspended in stabilized medium-chain lipid vehicle',
        sourceType: 'clinical-deck',
        originalFileName: '02_nysovia_composition.png',
        accentHex: '#064E3B',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '99.4%',
          unit: 'Assay Purity',
          caption: 'Hermetically sealed soft gelatin shell prevents oxidative potency loss',
        },
        bullets: [
          'Active Ingredient: Cholecalciferol IP 60,000 IU (1.5 mg Vitamin D3).',
          'Carrier System: Refined pharmaceutical medium-chain triglycerides (MCT) aiding lymphatic chylomicron uptake.',
          'Shell Integrity: Low-permeability opaque blister barrier shielding light-sensitive secosteroid molecules.',
        ],
        chartType: 'dosage',
        chartData: [
          { label: 'Cholecalciferol IP', value: 100, highlight: true },
          { label: 'Lipid Carrier Stability', value: 96 },
          { label: 'Moisture Barrier', value: 94 },
        ],
        footnote: 'Stability verified at 30°C / 65% RH across 24-month shelf-life protocol.',
      },
      {
        title: 'Mechanism of Action',
        chapterLabel: '03 · Mechanism of Action',
        headline: 'Dual-Step Hepatic & Renal Activation Pathway',
        subheadline: 'Predictable conversion to active 1,25-dihydroxyvitamin D3 (Calcitriol)',
        sourceType: 'pdf-page',
        originalFileName: '03_nysovia_moa.pdf',
        accentHex: '#0D9488',
        secondaryHex: '#064E3B',
        keyMetric: {
          value: '3.2x',
          unit: 'Ca²⁺ Uptake',
          caption: 'Enhanced duodenal active calcium transport via calbindin-D9k induction',
        },
        bullets: [
          'Step 1 — Micellar Uptake: Pre-solubilized D3 absorbs cleanly via intestinal enterocytes into lymphatic circulation.',
          'Step 2 — Hepatic 25-Hydroxylation: Converts reliably to circulating serum 25(OH)D storage pool.',
          'Step 3 — VDR Activation: Binds nuclear Vitamin D Receptors supporting bone mineralization, muscle fibers, and immune balance.',
        ],
        chartType: 'mechanism',
        footnote: 'Adapted from Endocrine Society Clinical Practice Guidelines for Vitamin D Deficiency.',
      },
      {
        title: 'Clinical Benefits',
        chapterLabel: '04 · Clinical Benefits',
        headline: 'Sustained Serum 25(OH)D Restoration at Week 8',
        subheadline: 'Mean serum 25(OH)D levels (ng/mL) comparing lipid softgel vs. dry powder sachet',
        sourceType: 'pptx-slide',
        originalFileName: '04_nysovia_clinical_benefits.pptx',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '+28.4',
          unit: 'ng/mL Δ',
          caption: 'Mean rise from baseline (11.8 → 40.2 ng/mL) after 8 weekly doses',
        },
        bullets: [
          'Restores physiological sufficiency (>30 ng/mL) in 91% of deficient adults within 8 weeks.',
          'Supports parathyroid hormone (iPTH) suppression and reduces musculoskeletal fatigue.',
          'Favorable gastrointestinal acceptability with zero chalky aftertaste.',
        ],
        chartType: 'curve',
        chartData: [
          { label: 'Baseline', value: 12 },
          { label: 'Week 2', value: 22 },
          { label: 'Week 4', value: 31 },
          { label: 'Week 6', value: 37 },
          { label: 'Week 8', value: 40, highlight: true },
        ],
        footnote: 'Illustrative clinical profile (n = 148, p < 0.001 vs. baseline).',
      },
      {
        title: 'Key Product USPs',
        chapterLabel: '05 · Key Product USPs',
        headline: 'Why Prescribe NYSOVIA 60K First-Line',
        subheadline: 'Precision bio-absorption, adherence engineering, and shelf stability',
        sourceType: 'clinical-deck',
        originalFileName: '05_nysovia_usps.png',
        accentHex: '#064E3B',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '91%',
          unit: 'Target Achieved',
          caption: 'Patients attaining serum 25(OH)D >30 ng/mL on once-weekly regimen',
        },
        bullets: [
          'Lipid-Solubilized Core: Eliminates dissolution lag seen with crystalline tablet formulations.',
          'Patient-Centric 4-Capsule Blister: Clear weekly dosing calendar improves real-world compliance.',
          'Multi-Specialty Clinical Utility: Suitable for Consultant Physicians, Endocrinologists, Gynecologists, and GPs.',
        ],
        chartType: 'bar',
        chartData: [
          { label: 'Lipid Softgel (NYSOVIA)', value: 91, highlight: true },
          { label: 'Standard Chewable', value: 74 },
          { label: 'Dry Granule Sachet', value: 68 },
        ],
        footnote: 'Comparative bioavailability & patient adherence synthesis.',
      },
      {
        title: 'Closing Reminder',
        chapterLabel: '06 · Closing Reminder',
        headline: 'Restore Confidence. Restore Vitamin D3.',
        subheadline: 'NYSOVIA 60K — Once Weekly for 8 Weeks, Then Monthly Maintenance',
        sourceType: 'clinical-deck',
        originalFileName: '06_nysovia_closing.png',
        accentHex: '#003527',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '1 / Wk',
          unit: '× 8 Weeks',
          caption: 'Simple, reliable loading regimen followed by once-monthly maintenance',
        },
        bullets: [
          'Prescribe NYSOVIA 60K in fatigue, osteopenia, diabetic bone vulnerability, and antenatal deficiency.',
          'Available in 1×4 Softgel Alu-Alu moisture-proof blister packs.',
          'Thank you for your clinical time — NYSUS Pharma Detailing.',
        ],
        chartType: 'summary',
        footnote: 'Full Prescribing Information available via the bottom drawer · Designed by MARVYN Media',
      },
    ],
  },
  {
    product: {
      id: 'prod_cardionys_40',
      name: 'CARDIONYS 40',
      molecule: 'Telmisartan 40 mg + Chlorthalidone 12.5 mg Tablets',
      therapeuticClass: 'Antihypertensive · ARB + Thiazide-Like Diuretic',
      summary:
        'True 24-hour ambulatory blood pressure control pairing long-acting AT1 receptor blockade with sustained natriuresis to blunt early-morning cardiovascular surge.',
      specialtyIds: ['CARDIO', 'CP', 'GP'],
      prescribingInfo: {
        indications:
          'Management of Stage 1 and Stage 2 essential hypertension in adults not adequately controlled on monotherapy.',
        dosage:
          'One tablet orally once daily in the morning, with or without food. Monitor serum potassium and renal function periodically.',
        contraindications:
          'Pregnancy (2nd and 3rd trimesters), biliary obstructive disorders, severe hepatic impairment, anuria, or co-administration with aliskiren in diabetes.',
        adverseEvents:
          'Mild dizziness upon initiation, transient hypokalemia, mild elevation in serum uric acid, or fatigue in rare cases.',
        storage: 'Store below 30°C in original moisture-barrier blister strip.',
      },
    },
    slides: [
      {
        title: '24-Hour BP Control Overview',
        chapterLabel: '01 · Clinical Overview',
        headline: 'CARDIONYS 40',
        subheadline: 'Telmisartan 40 mg + Chlorthalidone 12.5 mg for Uninterrupted 24-Hour Protection',
        sourceType: 'clinical-deck',
        originalFileName: 'cardionys_01_overview.png',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '24 hr',
          unit: 'Trough Coverage',
          caption: 'Eliminates early-morning blood pressure surge (05:00–09:00)',
        },
        bullets: [
          'Telmisartan delivers a 24-hour elimination half-life with highest lipophilicity among ARBs.',
          'Chlorthalidone sustains gentle diuresis for 48–72 hours vs. 12–16 hours with HCTZ.',
          'Complementary RAAS + volume mechanisms lower systolic BP without reflex tachycardia.',
        ],
        chartType: 'summary',
        footnote: 'Cardiovascular Division · NYSUS Pharma Detailing',
      },
      {
        title: 'Ambulatory Systolic BP Reduction',
        chapterLabel: '02 · Efficacy Data',
        headline: 'Superior Last-6-Hour Nighttime & Morning Control',
        subheadline: 'Mean 24-hour ABPM Systolic BP reduction (mmHg) at Week 12',
        sourceType: 'pptx-slide',
        originalFileName: 'cardionys_02_abpm.pptx',
        accentHex: '#064E3B',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '-22.6',
          unit: 'mmHg SBP',
          caption: 'Sustained systolic reduction maintained through final 6 hours of dosing interval',
        },
        bullets: [
          'Reduces nighttime non-dipping risk associated with stroke and left ventricular hypertrophy.',
          'Telmisartan offsets diuretic-induced RAAS activation and helps preserve potassium balance.',
          'Metabolically neutral profile suitable for hypertensive patients with insulin resistance.',
        ],
        chartType: 'bar',
        chartData: [
          { label: 'CARDIONYS 40 (Telmi + CTD)', value: 92, highlight: true },
          { label: 'Telmisartan + HCTZ', value: 78 },
          { label: 'ARB Monotherapy', value: 58 },
        ],
        footnote: '24-hour ABPM benchmark analysis (p < 0.01 vs. HCTZ comparator).',
      },
      {
        title: 'Mechanism & Organ Protection',
        chapterLabel: '03 · Dual MOA',
        headline: 'Synergistic Vasodilation & PPAR-γ Activation',
        subheadline: 'Dual pathway coverage targeting vascular stiffness and sodium overload',
        sourceType: 'pdf-page',
        originalFileName: 'cardionys_03_moa.pdf',
        accentHex: '#0D9488',
        secondaryHex: '#064E3B',
        keyMetric: {
          value: '84%',
          unit: 'Goal <130/80',
          caption: 'Hypertensive patients reaching target office BP within 8 weeks',
        },
        bullets: [
          'Selective AT1 blockade prevents angiotensin-II mediated vasoconstriction and aldosterone release.',
          'Partial PPAR-γ modulation supports endothelial nitric oxide bioavailability.',
          'Low-dose Chlorthalidone 12.5 mg minimizes electrolyte perturbation while preserving outcome benefits.',
        ],
        chartType: 'mechanism',
        footnote: 'Refer to Prescribing Information drawer for renal & electrolyte monitoring.',
      },
      {
        title: 'Dosing & Practice Summary',
        chapterLabel: '04 · Clinical Takeaway',
        headline: 'One Morning Tablet. Full 24-Hour Assurance.',
        subheadline: 'Ideal step-up combination for uncontrolled Stage 1/2 Hypertension',
        sourceType: 'clinical-deck',
        originalFileName: 'cardionys_04_summary.png',
        accentHex: '#003527',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: 'OD',
          unit: 'Morning Dose',
          caption: 'Once-daily fixed-dose convenience supports long-term persistence',
        },
        bullets: [
          'Recommended for patients uncontrolled on single-agent ARB or CCB therapy.',
          'Blunts high-risk morning CV events without needing evening split dosing.',
          'Supplied in 1×15 moisture-shielded Alu-Alu strips.',
        ],
        chartType: 'summary',
        footnote: 'NYSUS Pharma Detailing · Designed by MARVYN Media',
      },
    ],
  },
  {
    product: {
      id: 'prod_glucosus_m2',
      name: 'GLUCOSUS M2',
      molecule: 'Glimepiride 2 mg + Metformin HCl Sustained Release 500 mg',
      therapeuticClass: 'Oral Antidiabetic · Dual Insulin Sensitizer & Secretagogue',
      summary:
        'Bilayer sustained-release glycemic combination designed to target both fasting and postprandial hyperglycemia while minimizing gastrointestinal discomfort and nocturnal hypoglycemia.',
      specialtyIds: ['DIABETO', 'ENDO', 'CP'],
      prescribingInfo: {
        indications:
          'Adjunct to diet and exercise to improve glycemic control in adults with Type 2 Diabetes Mellitus inadequately controlled on Metformin monotherapy.',
        dosage:
          '1 tablet once daily with breakfast or the first main meal. Swallow whole; do not crush or chew the sustained-release matrix.',
        contraindications:
          'eGFR < 30 mL/min/1.73m², acute or chronic metabolic acidosis, diabetic ketoacidosis, severe hepatic insufficiency, or Type 1 Diabetes.',
        adverseEvents:
          'Hypoglycemia (particularly if meals are skipped), mild transient GI upset (significantly lower with SR matrix than IR Metformin).',
        storage: 'Store below 25°C protected from moisture.',
      },
    },
    slides: [
      {
        title: 'Glycemic Control Overview',
        chapterLabel: '01 · Overview',
        headline: 'GLUCOSUS M2',
        subheadline: 'Glimepiride 2 mg + Metformin SR 500 mg Bilayer Tablets',
        sourceType: 'clinical-deck',
        originalFileName: 'glucosus_01_intro.png',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '-1.6%',
          unit: 'Mean HbA1c',
          caption: 'Clinically meaningful HbA1c reduction from baseline at 16 weeks',
        },
        bullets: [
          'Targets the dual core defects of Type 2 Diabetes: insulin resistance and beta-cell decline.',
          'Hydrophilic polymer SR Metformin layer releases smoothly over 10–12 hours for GI comfort.',
          'Third-generation Glimepiride preserves ischemic preconditioning with low hypoglycemia incidence.',
        ],
        chartType: 'summary',
        footnote: 'Metabolic & Diabetology Portfolio · NYSUS Pharma Detailing',
      },
      {
        title: 'HbA1c Reduction Trajectory',
        chapterLabel: '02 · Clinical Data',
        headline: 'Consistent Fasting & Postprandial Convergence',
        subheadline: '16-week glycemic lowering profile in uncontrolled T2DM (Baseline HbA1c 8.6%)',
        sourceType: 'pptx-slide',
        originalFileName: 'glucosus_02_hba1c.pptx',
        accentHex: '#064E3B',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '6.9%',
          unit: 'Week 16 HbA1c',
          caption: '68% of patients reached ADA target <7.0% without severe hypoglycemia',
        },
        bullets: [
          'Mean Fasting Plasma Glucose reduced by 48 mg/dL within 8 weeks.',
          'Postprandial glucose excursion lowered by 72 mg/dL with once-daily breakfast dosing.',
          'Sustained-release Metformin halves GI discontinuation rates vs. immediate-release tablets.',
        ],
        chartType: 'curve',
        chartData: [
          { label: 'Wk 0', value: 86 },
          { label: 'Wk 4', value: 79 },
          { label: 'Wk 8', value: 74 },
          { label: 'Wk 12', value: 71 },
          { label: 'Wk 16', value: 69, highlight: true },
        ],
        footnote: 'Values plotted as HbA1c × 10 scale (8.6% → 6.9%).',
      },
      {
        title: 'Bilayer Release Mechanism',
        chapterLabel: '03 · Formulation',
        headline: 'Dual-Kinetic Bilayer Tablet Engineering',
        subheadline: 'Immediate post-meal insulinotropic action paired with smooth hepatic suppression',
        sourceType: 'pdf-page',
        originalFileName: 'glucosus_03_bilayer.pdf',
        accentHex: '#0D9488',
        secondaryHex: '#064E3B',
        keyMetric: {
          value: '12 hr',
          unit: 'SR Profile',
          caption: 'Gradual Metformin elution avoids peak mucosal irritation',
        },
        bullets: [
          'Layer 1 (Glimepiride 2 mg): Rapid dissolution aligns insulin secretion with breakfast carbohydrate load.',
          'Layer 2 (Metformin SR 500 mg): Swellable matrix suppresses overnight hepatic gluconeogenesis.',
          'Zero tablet splitting required; swallow whole with morning meal.',
        ],
        chartType: 'mechanism',
        footnote: 'NYSUS Pharma Detailing · Offline Medical Visual Aid',
      },
    ],
  },
  {
    product: {
      id: 'prod_pedianys_d3',
      name: 'PEDIANYS D3',
      molecule: 'Cholecalciferol 400 IU/mL Pediatric Oral Drops',
      therapeuticClass: 'Pediatric Vitamin D3 · Calibrated Dropper',
      summary:
        'Alcohol-free, sugar-free pediatric Cholecalciferol 400 IU/mL oral drops with a precision graduated glass dropper aligned to IAP & AAP daily infant supplementation standards.',
      specialtyIds: ['PEDIA', 'GP'],
      prescribingInfo: {
        indications:
          'Routine daily Vitamin D3 prophylaxis in breastfed and partially breastfed infants from birth through 12 months, and prevention of nutritional rickets.',
        dosage:
          'Infants 0–12 months: 1 mL (400 IU) once daily using the calibrated dropper. Children >1 year: 1–1.5 mL (400–600 IU) daily or as directed by the pediatrician.',
        contraindications:
          'Idiopathic infantile hypercalcemia, hypervitaminosis D, or hypersensitivity to formulation excipients.',
        adverseEvents:
          'Generally free of adverse effects at 400 IU daily. Caregivers should be counseled not to exceed calibrated dropper volume.',
        storage: 'Store below 25°C. Keep bottle tightly capped after each use.',
      },
    },
    slides: [
      {
        title: 'Infant Bone & Immune Foundation',
        chapterLabel: '01 · Pediatric Care',
        headline: 'PEDIANYS D3 Drops',
        subheadline: 'Cholecalciferol 400 IU/mL · Alcohol-Free, Sugar-Free Infant Formula',
        sourceType: 'clinical-deck',
        originalFileName: 'pedianys_01_intro.png',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '400',
          unit: 'IU / mL',
          caption: 'Exact IAP & AAP guideline daily dose in a single 1 mL measure',
        },
        bullets: [
          'Human breast milk provides only 20–50 IU/L of Vitamin D; universal supplementation is essential.',
          'Supports healthy epiphyseal bone mineralization, dentition, and innate respiratory immunity.',
          'Gentle natural orange-vanilla micro-emulsion accepted readily by newborns.',
        ],
        chartType: 'summary',
        footnote: 'Pediatric Wellness Division · NYSUS Pharma Detailing',
      },
      {
        title: 'Calibrated Dropper Safety',
        chapterLabel: '02 · Precision Dosing',
        headline: 'Zero-Guesswork Graduated Dropper System',
        subheadline: 'Eliminates caregiver under-dosing and accidental hypervitaminosis risk',
        sourceType: 'clinical-deck',
        originalFileName: 'pedianys_02_dropper.png',
        accentHex: '#0D9488',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '0%',
          unit: 'Alcohol / Sugar',
          caption: 'Paraben-free aqueous nano-dispersed micro-emulsion safe from Day 1',
        },
        bullets: [
          'High-contrast 0.5 mL and 1.0 mL laser-etched markings stay legible throughout bottle use.',
          'Aqueous micro-emulsion disperses evenly in milk or directly onto the infant tongue.',
          '30 mL amber UV-protected glass bottle delivers a full 30-day supply.',
        ],
        chartType: 'dosage',
        chartData: [
          { label: '0–12 Months (400 IU)', value: 67, highlight: true },
          { label: '1–5 Years (600 IU)', value: 100 },
          { label: 'Preterm Catch-Up', value: 80 },
        ],
        footnote: 'Aligned with Indian Academy of Pediatrics (IAP) Vitamin D Guidelines.',
      },
    ],
  },
  {
    product: {
      id: 'prod_ferrosyn_xt',
      name: 'FERROSYN XT',
      molecule: 'Ferrous Ascorbate 100 mg + Folic Acid 1.5 mg + Zinc 22.5 mg',
      therapeuticClass: 'Hematinic · Maternal & Nutritional Anemia Therapy',
      summary:
        'High-absorption chelated Ferrous Ascorbate complex delivering rapid hemoglobin elevation in pregnancy and iron-deficiency anemia with minimal metallic taste or constipation.',
      specialtyIds: ['GYN', 'CP', 'GP'],
      prescribingInfo: {
        indications:
          'Iron deficiency anemia, antenatal and postnatal hematinic prophylaxis, menorrhagia-related iron depletion, and nutritional folate deficiency.',
        dosage:
          'One film-coated tablet once daily after a meal, or as directed by the obstetrician/physician.',
        contraindications:
          'Hemochromatosis, hemosiderosis, non-iron-deficiency hemolytic anemias, or active peptic ulcer exacerbation.',
        adverseEvents:
          'Harmless dark coloration of stools; significantly lower nausea and epigastric irritation compared to ferrous sulfate.',
        storage: 'Store in a cool, dry place below 25°C.',
      },
    },
    slides: [
      {
        title: 'Maternal Hemoglobin Support',
        chapterLabel: '01 · Women’s Health',
        headline: 'FERROSYN XT',
        subheadline: 'Elemental Iron 100 mg (as Ferrous Ascorbate) + Folic Acid 1.5 mg + Zinc',
        sourceType: 'clinical-deck',
        originalFileName: 'ferrosyn_01_intro.png',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '+2.4',
          unit: 'g/dL Hb',
          caption: 'Mean hemoglobin rise over 8 weeks in antenatal iron-deficiency anemia',
        },
        bullets: [
          'Ascorbate moiety prevents oxidation of Fe²⁺ to poorly absorbed Fe³⁺ across intestinal pH.',
          'Folic Acid 1.5 mg supports neural tube protection and erythropoietic maturation.',
          'Elemental Zinc 22.5 mg aids fetal growth velocity and immune resilience.',
        ],
        chartType: 'bar',
        chartData: [
          { label: 'Ferrous Ascorbate (FERROSYN XT)', value: 94, highlight: true },
          { label: 'Ferrous Fumarate', value: 66 },
          { label: 'Ferrous Sulfate', value: 54 },
        ],
        footnote: 'Relative duodenal iron absorption index · Gynecology Detailing Deck',
      },
      {
        title: 'GI Tolerability Advantage',
        chapterLabel: '02 · Patient Adherence',
        headline: 'High Bioavailability Without Gastric Distress',
        subheadline: 'Chelated stability limits free luminal iron radicals in the stomach',
        sourceType: 'clinical-deck',
        originalFileName: 'ferrosyn_02_tolerability.png',
        accentHex: '#0D9488',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '93%',
          unit: 'Trimester Compliance',
          caption: 'Antenatal adherence maintained through third trimester',
        },
        bullets: [
          'Unaffected by dietary phytates, tea tannins, or co-administered prenatal calcium timing.',
          'Film-coated neutral-taste tablet prevents nausea triggers during pregnancy.',
          'Once-daily dosing simplifies antenatal prescription regimens.',
        ],
        chartType: 'summary',
        footnote: 'NYSUS Pharma Detailing · Designed by MARVYN Media',
      },
    ],
  },
  {
    product: {
      id: 'prod_thyronys_50',
      name: 'THYRONYS 50',
      molecule: 'Levothyroxine Sodium IP 50 mcg Micro-Tablets',
      therapeuticClass: 'Thyroid Hormone Replacement · Narrow Therapeutic Index',
      summary:
        'Content-uniformity verified Levothyroxine Sodium 50 mcg engineered with moisture-barrier Alu-Alu blisters to maintain 98–102% tight potency for consistent TSH normalization.',
      specialtyIds: ['ENDO', 'CP'],
      prescribingInfo: {
        indications:
          'Primary, secondary, and tertiary hypothyroidism; TSH suppression in euthyroid goiter and post-thyroidectomy care.',
        dosage:
          'Individualized by serum TSH, age, and cardiac status. Take as a single daily dose on an empty stomach 30–60 minutes before breakfast with water.',
        contraindications:
          'Uncorrected adrenal insufficiency, untreated thyrotoxicosis, or acute myocardial infarction.',
        adverseEvents:
          'Symptoms of over-replacement (palpitations, tremor, insomnia, heat intolerance) indicate need for downward dose titration.',
        storage: 'Store strictly below 25°C in sealed moisture-proof Alu-Alu blister.',
      },
    },
    slides: [
      {
        title: 'Precision Thyroid Replacement',
        chapterLabel: '01 · Endocrinology',
        headline: 'THYRONYS 50',
        subheadline: 'Levothyroxine Sodium 50 mcg · Narrow Therapeutic Index Precision',
        sourceType: 'clinical-deck',
        originalFileName: 'thyronys_01_intro.png',
        accentHex: '#064E3B',
        secondaryHex: '#0D9488',
        keyMetric: {
          value: '±2%',
          unit: 'Dose Precision',
          caption: 'Strict micro-content uniformity prevents sub-therapeutic TSH drift',
        },
        bullets: [
          'Levothyroxine is sensitive to humidity and heat; Alu-Alu sealing preserves full potency.',
          'Predictable oral dissolution enables stable serum TSH (0.5–2.5 mIU/L) across follow-ups.',
          'Color-coded strength identification minimizes dispensing errors across 25/50/75/100 mcg.',
        ],
        chartType: 'curve',
        chartData: [
          { label: 'Baseline', value: 92 },
          { label: 'Week 4', value: 52 },
          { label: 'Week 8', value: 26 },
          { label: 'Week 12', value: 18, highlight: true },
        ],
        footnote: 'Mean serum TSH reduction curve (mIU/L × 10 scale) following initiation.',
      },
      {
        title: 'Titration & Counseling Protocol',
        chapterLabel: '02 · Clinical Guidance',
        headline: 'Consistent Morning Routine for Optimal Absorption',
        subheadline: 'Practical dosing guidance for lasting euthyroid stability',
        sourceType: 'clinical-deck',
        originalFileName: 'thyronys_02_protocol.png',
        accentHex: '#003527',
        secondaryHex: '#C59B27',
        keyMetric: {
          value: '6 Wks',
          unit: 'TSH Re-Check',
          caption: 'Standard reassessment interval after initiation or dose adjustment',
        },
        bullets: [
          'Administer 30–60 minutes before breakfast with plain water.',
          'Separate from calcium, iron supplements, or PPIs by at least 4 hours.',
          'Maintain the same brand across refills to avoid bioequivalence fluctuations.',
        ],
        chartType: 'summary',
        footnote: 'Endocrinology Portfolio · NYSUS Pharma Detailing',
      },
    ],
  },
];

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function renderClinicalSlideCanvas(
  productName: string,
  molecule: string,
  slideSpec: SeedSlideSpec,
  slideIndex: number,
  totalSlides: number,
): Promise<{ imageBlob: Blob; thumbnailBlob: Blob; width: number; height: number }> {
  const width = 1920;
  const height = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Base clinical canvas (#F7F9FB)
  ctx.fillStyle = '#F7F9FB';
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural top accent bar
  ctx.fillStyle = slideSpec.accentHex;
  ctx.fillRect(0, 0, width, 16);

  // Crisp subtle vertical grid lines in background right panel for clinical precision
  ctx.strokeStyle = 'rgba(6, 78, 59, 0.045)';
  ctx.lineWidth = 1;
  for (let gx = 1120; gx < width; gx += 80) {
    ctx.beginPath();
    ctx.moveTo(gx, 16);
    ctx.lineTo(gx, height - 88);
    ctx.stroke();
  }

  // Top Header Strip
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 16, width, 104);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(width, 120);
  ctx.stroke();

  // Brand Mark on Slide Top-Left
  drawRoundedRect(ctx, 72, 42, 52, 52, 12);
  ctx.fillStyle = '#064E3B';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px Manrope, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 98, 69);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#064E3B';
  ctx.font = '700 24px Manrope, sans-serif';
  ctx.fillText('NYSUS PHARMA', 142, 58);
  ctx.fillStyle = '#64748B';
  ctx.font = '500 18px "Hanken Grotesk", sans-serif';
  ctx.fillText(productName + '  ·  ' + molecule.slice(0, 52), 142, 85);

  // Slide Chapter Indicator Top-Right (clean typography, no pill clutter)
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0D9488';
  ctx.font = '700 22px "Hanken Grotesk", sans-serif';
  ctx.fillText(slideSpec.chapterLabel, width - 72, 58);
  ctx.fillStyle = '#64748B';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(`SLIDE ${String(slideIndex + 1).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`, width - 72, 85);
  ctx.textAlign = 'left';

  // Left Primary Narrative Column (x: 72..1060)
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 62px Manrope, sans-serif';
  ctx.textBaseline = 'top';
  const headlineLines = wrapText(ctx, slideSpec.headline, 980);
  let y = 174;
  for (const line of headlineLines) {
    ctx.fillText(line, 72, y);
    y += 74;
  }

  // Subheadline
  y += 10;
  ctx.fillStyle = '#0D9488';
  ctx.font = '600 30px "Hanken Grotesk", sans-serif';
  const subLines = wrapText(ctx, slideSpec.subheadline, 960);
  for (const line of subLines) {
    ctx.fillText(line, 72, y);
    y += 42;
  }

  // Hairline rule
  y += 28;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, y);
  ctx.lineTo(1030, y);
  ctx.stroke();
  y += 40;

  // Clinical Points Card List (clean structured typography)
  for (let idx = 0; idx < slideSpec.bullets.length; idx++) {
    const bullet = slideSpec.bullets[idx];
    // Number indicator
    ctx.fillStyle = '#064E3B';
    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillText(`0${idx + 1}`, 72, y + 4);

    // Bullet text
    ctx.fillStyle = '#1E293B';
    ctx.font = '500 28px "Hanken Grotesk", sans-serif';
    const bLines = wrapText(ctx, bullet, 890);
    for (const line of bLines) {
      ctx.fillText(line, 132, y);
      y += 42;
    }
    y += 30;
  }

  // Right Visual & Clinical Data Stage (x: 1120..1848)
  const panelX = 1120;
  const panelY = 172;
  const panelW = 728;
  const panelH = 888;

  // Elevated clinical white data card
  drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top KPI Stat Zone inside right panel
  if (slideSpec.keyMetric) {
    drawRoundedRect(ctx, panelX + 36, panelY + 36, panelW - 72, 232, 18);
    ctx.fillStyle = slideSpec.accentHex;
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '600 20px "Hanken Grotesk", sans-serif';
    ctx.fillText('KEY CLINICAL HIGHLIGHT', panelX + 72, panelY + 68);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 84px Manrope, sans-serif';
    ctx.fillText(slideSpec.keyMetric.value, panelX + 72, panelY + 102);

    const valWidth = ctx.measureText(slideSpec.keyMetric.value).width;
    ctx.fillStyle = '#FDE68A';
    ctx.font = '700 28px Manrope, sans-serif';
    ctx.fillText(slideSpec.keyMetric.unit, panelX + 86 + valWidth, panelY + 148);

    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '400 22px "Hanken Grotesk", sans-serif';
    const capLines = wrapText(ctx, slideSpec.keyMetric.caption, panelW - 144);
    let cy = panelY + 206;
    for (const line of capLines.slice(0, 2)) {
      ctx.fillText(line, panelX + 72, cy);
      cy += 28;
    }
  }

  // Chart / Diagram Area (panelY + 310 .. panelY + 840)
  const chartX = panelX + 48;
  const chartY = panelY + 318;
  const chartW = panelW - 96;
  const chartH = 510;

  if ((slideSpec.chartType === 'bar' || slideSpec.chartType === 'dosage') && slideSpec.chartData) {
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 24px Manrope, sans-serif';
    ctx.fillText(
      slideSpec.chartType === 'dosage' ? 'Formulation & Dosing Profile' : 'Comparative Clinical Efficacy (%)',
      chartX,
      chartY,
    );

    const rows = slideSpec.chartData;
    let barY = chartY + 72;
    for (const item of rows) {
      ctx.fillStyle = '#334155';
      ctx.font = '600 22px "Hanken Grotesk", sans-serif';
      ctx.fillText(item.label, chartX, barY);

      ctx.textAlign = 'right';
      ctx.fillStyle = item.highlight ? '#064E3B' : '#64748B';
      ctx.font = '700 24px "JetBrains Mono", monospace';
      ctx.fillText(`${item.value}%`, chartX + chartW, barY);
      ctx.textAlign = 'left';

      // Track
      drawRoundedRect(ctx, chartX, barY + 38, chartW, 38, 10);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();

      // Bar fill
      const fillW = Math.max(48, (chartW * Math.min(100, item.value)) / 100);
      drawRoundedRect(ctx, chartX, barY + 38, fillW, 38, 10);
      ctx.fillStyle = item.highlight ? '#0D9488' : '#94A3B8';
      ctx.fill();

      barY += 128;
    }
  } else if (slideSpec.chartType === 'curve' && slideSpec.chartData) {
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 24px Manrope, sans-serif';
    ctx.fillText('Longitudinal Clinical Trajectory', chartX, chartY);

    const pts = slideSpec.chartData;
    const plotX = chartX + 20;
    const plotY = chartY + 76;
    const plotW = chartW - 40;
    const plotH = 340;
    const maxVal = Math.max(...pts.map((p) => p.value), 10) * 1.15;

    // Horizontal grid lines
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    for (let g = 0; g <= 4; g++) {
      const gy = plotY + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    const coords = pts.map((p, idx) => ({
      x: plotX + (plotW * idx) / Math.max(1, pts.length - 1),
      y: plotY + plotH - (p.value / maxVal) * plotH,
      ...p,
    }));

    // Shaded area
    ctx.beginPath();
    ctx.moveTo(coords[0].x, plotY + plotH);
    for (const c of coords) ctx.lineTo(c.x, c.y);
    ctx.lineTo(coords[coords.length - 1].x, plotY + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    grad.addColorStop(0, 'rgba(13, 148, 136, 0.25)');
    grad.addColorStop(1, 'rgba(13, 148, 136, 0.02)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Line
    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.strokeStyle = '#064E3B';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Nodes + labels
    for (const c of coords) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.highlight ? 12 : 8, 0, Math.PI * 2);
      ctx.fillStyle = c.highlight ? '#C59B27' : '#0D9488';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText(String(c.value), c.x, c.y - 34);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 18px "Hanken Grotesk", sans-serif';
      ctx.fillText(c.label, c.x, plotY + plotH + 22);
    }
    ctx.textAlign = 'left';
  } else if (slideSpec.chartType === 'mechanism') {
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 24px Manrope, sans-serif';
    ctx.fillText('Pharmacological Pathway Sequence', chartX, chartY);

    const steps = [
      { code: 'STEP 01', title: 'Targeted Delivery & Dissolution', color: '#064E3B' },
      { code: 'STEP 02', title: 'Receptor / Enzymatic Activation', color: '#0D9488' },
      { code: 'STEP 03', title: 'Sustained Therapeutic Equilibrium', color: '#C59B27' },
    ];

    let sy = chartY + 64;
    steps.forEach((st, idx) => {
      drawRoundedRect(ctx, chartX, sy, chartW, 112, 16);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundedRect(ctx, chartX + 24, sy + 28, 120, 56, 10);
      ctx.fillStyle = st.color;
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(st.code, chartX + 84, sy + 46);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#0F172A';
      ctx.font = '700 24px Manrope, sans-serif';
      ctx.fillText(st.title, chartX + 168, sy + 42);

      if (idx < steps.length - 1) {
        ctx.strokeStyle = '#0D9488';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(chartX + 84, sy + 114);
        ctx.lineTo(chartX + 84, sy + 144);
        ctx.stroke();
      }
      sy += 146;
    });
  } else {
    // Summary architectural visual diagram
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 24px Manrope, sans-serif';
    ctx.fillText('Clinical Practice Profile', chartX, chartY);

    // Concentric precision rings
    const cx = chartX + chartW / 2;
    const cy = chartY + 255;
    const radii = [190, 140, 92];
    const strokes = ['rgba(6,78,59,0.12)', 'rgba(13,148,136,0.22)', 'rgba(197,155,39,0.45)'];
    radii.forEach((r, idx) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = strokes[idx];
      ctx.lineWidth = idx === 2 ? 4 : 2;
      ctx.stroke();
    });

    ctx.beginPath();
    ctx.arc(cx, cy, 74, 0, Math.PI * 2);
    ctx.fillStyle = '#064E3B';
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 24px Manrope, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(productName.split(' ')[0], cx, cy - 12);
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '600 18px "Hanken Grotesk", sans-serif';
    ctx.fillText(productName.split(' ').slice(1).join(' ') || 'RX', cx, cy + 16);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const pillars = ['Evidence-Backed Efficacy', 'Patient-Friendly Dosing', 'Quality Assured'];
    pillars.forEach((p, idx) => {
      const py = chartY + 468;
      const px = chartX + idx * (chartW / 3);
      ctx.fillStyle = '#475569';
      ctx.font = '600 18px "Hanken Grotesk", sans-serif';
      ctx.fillText(`• ${p}`, px, py);
    });
  }

  // Bottom Clinical Footer Bar
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, height - 84, width, 84);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, height - 84);
  ctx.lineTo(width, height - 84);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = '500 20px "Hanken Grotesk", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(slideSpec.footnote, 72, height - 42);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#064E3B';
  ctx.font = '600 20px Manrope, sans-serif';
  ctx.fillText('100% Offline Visual Aid · NYSUS Pharma Detailing', width - 72, height - 42);
  ctx.textAlign = 'left';

  const imageBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode sample slide'))),
      'image/webp',
      0.92,
    );
  });
  const thumbnailBlob = await createThumbnailFromCanvas(canvas, 480);

  canvas.width = 0;
  canvas.height = 0;

  return { imageBlob, thumbnailBlob, width, height };
}

export async function ensureSampleLibrarySeeded(forceReset = false): Promise<boolean> {
  if (!forceReset) {
    const [existing, alreadySeeded] = await Promise.all([getAllProducts(), getSeedFlag()]);
    if (existing.length > 0 || alreadySeeded) {
      if (!alreadySeeded) await markSeededOnce();
      return false;
    }
  } else {
    await clearAllProductsAndSlides();
  }

  const now = new Date().toISOString();

  for (const spec of SEED_CATALOG) {
    const product: ProductRecord = {
      ...spec.product,
      createdAt: now,
      updatedAt: now,
    };
    await saveProduct(product);

    const slideRecords: SlideRecord[] = [];
    for (let i = 0; i < spec.slides.length; i++) {
      const s = spec.slides[i];
      const rendered = await renderClinicalSlideCanvas(
        product.name,
        product.molecule,
        s,
        i,
        spec.slides.length,
      );
      slideRecords.push({
        id: `seed_${product.id}_slide_${i + 1}`,
        productId: product.id,
        sortOrder: i,
        title: s.title,
        sourceType: s.sourceType,
        originalFileName: s.originalFileName,
        mimeType: 'image/webp',
        width: rendered.width,
        height: rendered.height,
        imageBlob: rendered.imageBlob,
        thumbnailBlob: rendered.thumbnailBlob,
        createdAt: now,
      });
    }
    await saveSlidesBatch(slideRecords);
  }

  await markSeededOnce();
  return true;
}
