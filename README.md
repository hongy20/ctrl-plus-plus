# 🎮 Ctrl++

The official **LEGO Control+** and **Powered Up** apps for remote-controlled vehicles offer a frustrating driving experience: on-screen touch sliders lack tactile feedback, holding a steady cruising speed is difficult, and braking is strictly **all-or-nothing**—lifting your thumb or hitting the brake either lets the car coast freely or locks the wheels with an abrupt jerk instead of slowing down smoothly like a real car.

**Ctrl++** replaces the stock app with a direct **Mobile Web** controller with pre-programmed driving functionalities running right in your phone's browser:
- **Realistic Driving & Smooth Braking:** Tilt your phone to steer, hold steady cruising speeds, and slow down smoothly with progressive braking.
- **Automated Driving Tricks:** Execute one-tap stunts and maneuvers like **parallel parking**, **3-point turns**, and **U-turns** using the car's built-in sensors.
- **First-Person Camera & Home Racing (Future):** Mount a lightweight wireless camera to build mixed-reality living-room racing games inspired by ***Mario Kart Live: Home Circuit***.

## 🛠️ Hardware

**Ctrl++** supports any LEGO vehicle powered by a **LEGO Powered Up / Control+ Bluetooth Hub** (via the [LEGO Wireless Protocol v3](https://lego.github.io/lego-ble-wireless-protocol-docs/index.html)) through built-in vehicle profiles and customizable port/wheel settings. I use my stock **[LEGO Technic 42124 Off-Road Buggy](https://www.lego.com/en-us/product/off-road-buggy-42124)** for debugging and testing:

<p align="center">
  <img src="https://cdn.rebrickable.com/media/sets/42124-1.jpg" alt="LEGO Technic 42124 Off-Road Buggy" width="420" />
</p>

## 🚀 Quick Start
1. Open **[https://hongy20.github.io/ctrl-plus-plus/](https://hongy20.github.io/ctrl-plus-plus/)** in **Android Chrome** (or run `npm install && npm run dev` for local development).
2. Turn on your LEGO Hub, tap **Connect**, choose your vehicle profile (default: **42124 Off-Road Buggy**), and run **Steering & Speed Calibration**.

## 🧠 SDLC (Software Development Life Cycle)

This project adopts **AI-Native Spec-Driven Development (SDD)**. Instead of writing code manually or relying on unstructured "vibe coding" prompts, **specifications are treated as the primary artifact and single source of truth**. Every feature begins by defining clear system boundaries, state machines, and behavioral requirements in plain language; autonomous AI agents then take over to plan, write tests, implement, review, and verify the code against those specs.

*In short, the goal is to build and evolve this entire project through specifications alone—without writing or editing a single line of source code by hand.*

## 📖 Reading Specifications on Kindle (KOReader OPDS)

Every OpenSpec documentation update on `main` compiles a reflowable EPUB3, archives it as a versioned **GitHub Release** (`specs-YYYY-MM-DD-<sha>`), and updates a single static **OPDS catalog** on GitHub Pages pointing directly to that latest release—no Kindle scripts, third-party cloud storage, or per-release Kindle setup needed:

- **OPDS Catalog URL:** `https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml`
- **Structure:**
  - **Part I — Current Behavior:** Shipped behavior and system rules currently active on `main`.
  - **Part II+ — Active Changes:** Unarchived changes separated by progress into Implemented (`[IMPLEMENTED]`), In-Progress (`[IN PROGRESS]`), and Proposed (`[PROPOSED]`) parts with task counts and links back to Part I (empty intermediate parts are omitted).
- **Historical Releases:** All published EPUB versions remain archived on the repository's **Releases** page.

### Adding the Catalog in KOReader
1. Connect your Kindle to Wi-Fi and open **KOReader**.
2. Open the top menu → **Search** (magnifying glass) → **OPDS catalog**.
3. Tap **+** to add a catalog, name it **Ctrl++ Specs**, and enter:
   `https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml`
4. Open **Ctrl++ Specs** and download **Ctrl++ Specifications** (`EPUB`). You never need to add a new URL for future releases—just re-open the catalog anytime to check the latest build date/commit and pull the newest release.

