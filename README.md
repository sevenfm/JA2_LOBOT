# JA2 1.13+AI — LOBOT `Filters.xml` & Interactive Visual Editor

Updated and C++-engine-validated `TableData/LogicalBodyTypes/Filters.xml` definitions for JA2 1.13+AI item mods — **strictly `Filters.xml` only** (zero `Items.xml` modifications required).

## Live Interactive Visual Dashboard & Editor
👉 **[Open the Interactive LOBOT Visual Dashboard & Editor](https://sevenfm.github.io/JA2_LOBOT/)**

- Browse every mod side-by-side with extracted LOBOT RGM sprite previews and `BigItems` thumbnails.
- **Click any item card** to reassign it between compatible LOBOT sprite categories (with automatic engine mirroring for left-hand pistols, holsters, blunt melee, dual-layer vests/pants, and attachments).
- Edits auto-save locally in your browser (`localStorage`) with a clear **EDITED VERSION** banner, **View Changes / Undo**, **Import Filters.xml**, **Reset to Original**, and **Download Modified Filters.xml** — no GitHub login required.

## Summary & C++ Engine Validation

All 7 `Filters.xml` files have been simulated against the JA2 1.13+AI C++ LOBOT rules (`FilterDB.cpp`, `Filter.cpp`, `BodyTypeDB.cpp`, `BodyType.h`, and `Animation Control.cpp:DetermineSoldierAnimationSurface`) with **0 errors**:

| Mod | Patch File | Engine Errors | Weapons (Specific / Generic) | Armour Mapped | LBE Mapped |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Data-1.13** | [Filters.xml](Filters/Data-1.13/TableData/LogicalBodyTypes/Filters.xml) | **0** | 350 specific / 0 generic | 67 | 78 |
| **Data-SDO** | [Filters.xml](Filters/Data-SDO/TableData/LogicalBodyTypes/Filters.xml) | **0** | 638 specific / 0 generic | 87 | 59 |
| **Data-AFS** | [Filters.xml](Filters/Data-AFS/TableData/LogicalBodyTypes/Filters.xml) | **0** | 1172 specific / 77 generic | 92 | 109 |
| **Data-AIM** | [Filters.xml](Filters/Data-AIM/TableData/LogicalBodyTypes/Filters.xml) | **0** | 911 specific / 8 generic | 313 | 144 |
| **Data-AV** | [Filters.xml](Filters/Data-AV/TableData/LogicalBodyTypes/Filters.xml) | **0** | 823 specific / 10 generic | 216 | 120 |
| **Data-BRAINMOD** | [Filters.xml](Filters/Data-BRAINMOD/TableData/LogicalBodyTypes/Filters.xml) | **0** | 1346 specific / 13 generic | 371 | 166 |
| **Data-IoV_Revised** | [Filters.xml](Filters/Data-IoV_Revised/TableData/LogicalBodyTypes/Filters.xml) | **0** | 1125 specific / 7 generic | 178 | 116 |

## Installation
1. Download the desired `Filters.xml` (either directly from the repo or after customizing it in the Interactive Editor).
2. Copy `Filters/Data-<Mod>/TableData/LogicalBodyTypes/Filters.xml` into your JA2 1.13 installation's matching `Data-<Mod>/TableData/LogicalBodyTypes/` folder (preserving folder structure).
3. No `Items.xml` edits are needed.

## Technical Highlights
* **Universal `<WEAPON_TWOHANDED>` Stance Guards:** Core stance filters (`HasPistolInHand`, `HasPistolInLeftHand`, `HasPistolOrMPistolInRightHand`, `HasRifleTypeWeaponInHand`) and every gun leaf filter enforce `<WEAPON_TWOHANDED>` / `<LEFT_WEAPON_TWOHANDED>`, preventing invisible weapons or sleeve desync even if `Items.xml` `TwoHanded` flags are modified.
* **Dual-Layer Gear & Native Engine Criteria:** Torso armour + sleeves (`VEST_ARMOR` + `VEST_SLEEVES`), leg armour/kneepads + pants (`LEG_ARMOR` + `LEG_PANTS`), native `<UNDERARMOR_SHIRT>1</UNDERARMOR_SHIRT>` and `<KNEEPADS>1</KNEEPADS>`, and CAF/NAS bitwise camo attachments (`*POSATTACHMENT0..3`).
* **Strict NIV/NAS Legality:** Excludes OIV-only items (`OLD_INVENTORY_ITEM_NUMBER`), OAS-only items (`AttachmentSystem=1`), and dead placeholders (`ubCoolness=0, ubGraphicNum=0`).
* **Expat Single-Line List Invariant:** All `<... op="in">` lists are written on single unbroken lines and empty filters use `-1`.
