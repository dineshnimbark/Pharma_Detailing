---
name: Pharma Detailing Tablet System
colors:
  surface: '#f7f9fb'
  surface-dim: '#d8dadc'
  surface-bright: '#f7f9fb'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f6'
  surface-container: '#eceef0'
  surface-container-high: '#e6e8ea'
  surface-container-highest: '#e0e3e5'
  on-surface: '#191c1e'
  on-surface-variant: '#404944'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f3'
  outline: '#707974'
  outline-variant: '#bfc9c3'
  surface-tint: '#2b6954'
  primary: '#003527'
  on-primary: '#ffffff'
  primary-container: '#064e3b'
  on-primary-container: '#80bea6'
  inverse-primary: '#95d3ba'
  secondary: '#006a61'
  on-secondary: '#ffffff'
  secondary-container: '#86f2e4'
  on-secondary-container: '#006f66'
  tertiary: '#3c2c00'
  on-tertiary: '#ffffff'
  tertiary-container: '#574100'
  on-tertiary-container: '#d8ac38'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#b0f0d6'
  primary-fixed-dim: '#95d3ba'
  on-primary-fixed: '#002117'
  on-primary-fixed-variant: '#0b513d'
  secondary-fixed: '#89f5e7'
  secondary-fixed-dim: '#6bd8cb'
  on-secondary-fixed: '#00201d'
  on-secondary-fixed-variant: '#005049'
  tertiary-fixed: '#ffdf98'
  tertiary-fixed-dim: '#eec14b'
  on-tertiary-fixed: '#251a00'
  on-tertiary-fixed-variant: '#5a4300'
  background: '#f7f9fb'
  on-background: '#191c1e'
  surface-variant: '#e0e3e5'
typography:
  display-lg:
    fontFamily: Manrope
    fontSize: 2.25rem
    fontWeight: '700'
    lineHeight: 2.75rem
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Manrope
    fontSize: 1.75rem
    fontWeight: '700'
    lineHeight: 2.25rem
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Manrope
    fontSize: 1.375rem
    fontWeight: '600'
    lineHeight: 1.875rem
  headline-sm:
    fontFamily: Manrope
    fontSize: 1.125rem
    fontWeight: '600'
    lineHeight: 1.5rem
  body-lg:
    fontFamily: Hanken Grotesk
    fontSize: 1.125rem
    fontWeight: '400'
    lineHeight: 1.75rem
  body-md:
    fontFamily: Hanken Grotesk
    fontSize: 1rem
    fontWeight: '400'
    lineHeight: 1.5rem
  body-sm:
    fontFamily: Hanken Grotesk
    fontSize: 0.875rem
    fontWeight: '400'
    lineHeight: 1.25rem
  label-lg:
    fontFamily: Hanken Grotesk
    fontSize: 0.875rem
    fontWeight: '600'
    lineHeight: 1.25rem
    letterSpacing: 0.02em
  label-md:
    fontFamily: Hanken Grotesk
    fontSize: 0.75rem
    fontWeight: '600'
    lineHeight: 1rem
    letterSpacing: 0.03em
  clinical-stat:
    fontFamily: Manrope
    fontSize: 2.75rem
    fontWeight: '800'
    lineHeight: 3rem
    letterSpacing: -0.03em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 2rem
  space-xs: 0.375rem
  space-sm: 0.75rem
  space-md: 1.25rem
  space-lg: 2rem
  space-xl: 3rem
---

## Brand & Style

This design system establishes a clinical, high-confidence visual architecture specifically engineered for pharmaceutical sales representatives detailing to healthcare practitioners (HCPs) on landscape Android tablets (10.1" and 11"). 

### Brand Personality & Core Audience
- **Target Audience:** Medical representatives and busy clinicians/physicians in active, low-dwell-time hospital or clinic consultations.
- **Brand Ethos:** "Rooted in Trust. Growing Digital." The interface embodies rigorous medical authority, scientific clarity, and seamless digital responsiveness.
- **Emotional Response:** Inspires peer-level clinical trust, precision, cognitive ease, and professional composure under rapid presentation settings.

### Visual Style Movement
The visual language operates under a refined **Corporate / Modern Clinical Precision** framework. It balances architectural restraint with tactile responsiveness:
- **Clinical Airspace:** Clean, high-legibility slate surfaces with clear contrast that resist clinical glare under hospital lighting.
- **Offline-First Stability:** Explicit, static indicators of stored state, zero loading spinners or network ambiguity, and deterministic interaction states.
- **Ergonomic Directness:** Elevated touch affordances calibrated for rapid arm’s-length tablet presentation and handoffs between reps and physicians.

## Colors

The palette directly reflects the identity's grounding in medical credibility and digital execution:

- **Primary (`#064E3B` - Deep Forest Slate):** Represents stability, pharmacological rigor, and institutional trust. Used for persistent primary navigation, header bars, critical interactive CTA buttons, and foundational typography.
- **Secondary (`#0D9488` - Clinical Teal):** Signals clinical precision, mechanism-of-action highlights, interactive active states, progress indicators, and data visualization highlights.
- **Tertiary (`#C59B27` - Precision Ochre Gold):** Reserved strictly for key clinical efficacy metrics, primary study callouts, key takeaways, and critical validation badges.
- **Neutral Canvas (`#F8FAFC` - Medical Slate):** Prevents the stark eye strain of pure white while maintaining clinical sterility and high contrast across diverse tablet panel calibrations.
- **Functional Supporting Tones:** Deep neutral slate (`#0F172A`) for primary clinical copy, cool grey (`#64748B`) for secondary metadata and dosage annotations, and soft border dividers (`#E2E8F0`) for clean structural segregation.

## Typography

Typography prioritizes rapid clinical scanability across landscape presentation angles.

- **Headlines (Manrope):** Geometric, solid, and commanding. The modern geometric structure ensures clinical claims, molecule names, and trial titles remain distinct and authoritative at an arm's-length viewing distance.
- **Body & Labels (Hanken Grotesk):** Clean, crisp, neutral sans-serif typography engineered for high legibility in complex study methodologies, drug interaction notes, and dosing instructions.
- **Clinical Hierarchy:** Large numerical values in trial efficacy charts utilize `clinical-stat` paired immediately with `label-md` descriptors to make study outcomes readable within two seconds of visual inspection.

## Layout & Spacing

The layout is architected around a landscape-first tablet grid, optimized for 10.1-inch (1920×1200) and 11-inch (2388×1668 / 2560×1600) Android panels.

### Layout Philosophy
- **Fixed Structured Landscape Grid:** An asymmetric 12-column layout. The left 2 columns are permanently or collapsibly assigned to the detailing navigation flow (Slide Deck Outline / Key Clinical Points), leaving 10 columns dedicated to presentation canvas and interactive clinical data.
- **Thumb-Zone Anchoring:** Primary navigation advances, chapter scrubbing, and safety prescribing disclosure buttons are pinned to the lower quadrant corners for single-handed thumb triggering while holding the tablet with two hands.
- **Touch Target Integrity:** Every interactive zone strictly enforces a minimum touch dimension of 48×48dp (ideally 56dp for high-stress presentation situations) with `space-sm` minimum separation between targets to prevent accidental taps.

## Elevation & Depth

To guarantee ultra-crisp performance on offline Android hardware without frame drops during rapid slide swiping, depth is constructed via **tonal layering and low-contrast clinical borders** rather than heavy dynamic blur rendering.

- **Base Surface (Level 0):** Pure `#F8FAFC` medical slate canvas background.
- **Card & Stage Layer (Level 1):** Solid `#FFFFFF` cards, framed with a 1px crisp outline of `#E2E8F0`. When elevated focus is required, an ambient drop shadow with a soft green-slate tint (`rgba(6, 78, 59, 0.06)`) and 12px blur radius is applied.
- **Overlays & Safety Popovers (Level 2):** `#FFFFFF` surfaces with a 1.5px `#0D9488` keyline accent or soft 24px ambient blur (`rgba(15, 23, 42, 0.12)`) for FDA/regulatory disclosures, full drug monographs, and prescribing reference modals.
- **Offline Persistent State:** A subtle, permanent top-right offline health pill uses an inset border to communicate zero-latency local database storage.

## Shapes

The interface embraces a balanced modern radius (`0.5rem` / 8px for standard interactive components, `1rem` / 16px for content cards).

- **Buttons & Controls:** Use `roundedness: 2` (8px), conveying structural discipline and tactile precision without being overly harsh or childishly circular.
- **Data Callouts & Metric Tiles:** Feature `1rem` rounding to soften high-density clinical evidence and frame clinical graphs cleanly.
- **Status Pills & Chapter Badges:** Retain a full pill silhouette (`9999px`) to immediately differentiate contextual indicators from clickable action cards.

## Components

### Detailing Buttons
- **Primary Detailing Action:** Solid `#064E3B` fill, `#FFFFFF` text, 52px height, 16px horizontal padding. Active states transition to `#043629` instantly with no delay.
- **Secondary Action (Mechanism / Efficacy Toggle):** Transparent background with a 1.5px `#0D9488` border and `#0D9488` typography.
- **Key Takeaway Action:** Outlined or tinted with `#C59B27` for high-priority study highlights.

### Clinical Data Cards
- Container built from `#FFFFFF` with 1px `#E2E8F0` border and 16px corner radius.
- Headers integrate an icon anchor in Medical Teal (`#0D9488`) accompanied by a bold `headline-sm` title.
- Card footers cleanly isolate sample sizes (*n=*), p-values, and trial methodology in `body-sm` cool grey.

### Offline & Sync Status Badges
- Compact 32px pill-shaped status indicator pinned to the persistent application bar.
- Shows solid `#064E3B` background with an emerald status dot and bold `label-md` label: "LOCAL STORAGE ACTIVE • 100% READY".

### Clinical Study Segmented Controls / Chips
- Multi-study switcher (e.g., Phase III Trial A vs. Trial B).
- Inactive state: `#F1F5F9` background, `#475569` text, 44px tap target.
- Selected state: `#064E3B` background, `#FFFFFF` text, subtle shadow elevation.

### Interactive Sliders & Dosage Selectors
- High-visibility track (6px thickness) in `#E2E8F0` with completed track filled in `#0D9488`.
- Slider thumb has a minimum 36px touch radius with an internal white center and a 3px `#064E3B` rim for effortless drag interaction on capacitive screens.

### Mandatory Prescribing Information Drawer
- Docked tab at the bottom edge with a high-contrast `#064E3B` grab-handle bar.
- Expands into an immediate, non-blocking 40% height bottom sheet with dual-column scrollable full prescribing disclosures, contraindications, and adverse events.