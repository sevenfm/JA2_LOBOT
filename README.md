# JA2 1.13+AI — LOBOT `Filters.xml` & Visual QA Dashboard

Updated and C++-engine-validated `TableData/LogicalBodyTypes/Filters.xml` definitions for JA2 1.13+AI item mods — **strictly `Filters.xml` only** (zero `Items.xml` modifications required).

## Live Visual Inspection Dashboard
👉 **[Open the Interactive LOBOT Visual Dashboard](https://sevenfm.github.io/JA2_LOBOT/)**

Browse every mod side-by-side with extracted LOBOT RGM sprite previews and `BigItems` thumbnails, search by item name/ID/filter, and click **Report** on any item card to submit a sprite suggestion via GitHub Issues.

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
1. Download the desired `Filters.xml` (or clone/download the `Filters/` folder).
2. Copy `Filters/Data-<Mod>/TableData/LogicalBodyTypes/Filters.xml` into your JA2 1.13 installation's matching `Data-<Mod>/TableData/LogicalBodyTypes/` folder (preserving folder structure).
3. No `Items.xml` edits are needed.

## Technical Highlights
* **Stock-Folding & 1H/2H Stance Guards (`<WEAPON_TWOHANDED>`):** Updated `HasPistolInHand`, `HasMPistolInHand`, `HasPistolInLeftHand`, `HasMPistolInLeftHand`, `HasPistolOrMPistolInRightHand`, and `HasRifleTypeWeaponInHand` with `<WEAPON_TWOHANDED>` / `<LEFT_WEAPON_TWOHANDED>` guards and explicit non-pistol 1-handed ID lists. Weapons with folded (`TwoHanded=0`) vs. unfolded (`TwoHanded=1`) stocks visually transition cleanly between 1H and 2H sprites without disappearing or desyncing sleeves.
* **Unmodified `Items.xml` Compatibility:** All 7 `Filters.xml` files match unmodified mod `Items.xml` flags (e.g., `Data-AFS #4297 Colt Single Action Army` has `<TwoHanded>1</TwoHanded>` in unmodified AFS and is mapped to a compatible 2H sprite so it renders visibly).
* **Surgical Baseline Fixes (`Data-1.13` & `Data-SDO`):** Removed nonexistent item IDs (`1762, 1765–1774` in `Data-1.13`; `1762` in `Data-SDO`), fixed `#1352 Hand Mortar` (`TwoHanded=0` → `HasShortyInHand`), and fixed `Data-SDO` `#2400 Skorpion vz.82` → `HasUziInHand` & `#2403 Agram 2000` → `HasM12InHand`.
* **Expat Single-Line List Invariant:** All `<... op="in">` lists are kept on single unbroken lines to avoid the Expat `FilterDB::CharacterDataHandle` newline split bug, and unused filters use `-1` instead of `0` (empty slot) or empty `<Filter>` blocks.
* **Camo & Ghillie Attachments:** Populated `*POSATTACHMENT0..3` slots for attachable ghillie pieces, camo helmet covers, balaclavas, and camo/underarmour shirts.

## Reporting Sprite Mismatches
Spot a weapon, helmet, vest, or pair of pants that would look better with a different LOBOT sprite? Click the **Report** button on that item in the [Live Visual Dashboard](https://sevenfm.github.io/JA2_LOBOT/) to open a pre-filled GitHub Issue.
