# The Lost & Found Detective

An AI-powered Lost & Found platform built for **PROMPTWARS × NIAT_KKH** using **Google Gemini** multimodal vision & reasoning, **Google Cloud Storage**, and **Google Cloud Run**.

## Problem Alignment

The Lost & Found Detective automates campus belonging recovery through a multi-step agentic workflow:

1. **Intake & Vision Analysis (`Intake Detective`)**: Accepts lost/found reports with photo uploads, validates image magic bytes, stores images in Google Cloud Storage (when `GCS_BUCKET_NAME` is configured), and extracts structured visual attributes and private verification hints using Google Gemini (`@google/genai`).
2. **Spatial-Temporal Candidate Search (`Geo-Temporal Agent`)**: Evaluates campus zone proximity (NIAT Annamacharya buildings and common areas) and loss-to-find timeline plausibility.
3. **Cross-Modal Detective Scoring (`Matching Detective`)**: Combines visual/semantic similarity, location proximity, temporal plausibility, and category alignment into a 0–100 confidence score with transparent breakdowns.
4. **Ownership Verification (`Verification Agent`)**: Generates non-leaking verification challenges from hidden clues and evaluates claimant answers before unlocking any private contact or pickup details.
5. **Notifications & Recovery Handoff (`Recovery Coordinator`)**: Sends real-time notifications, issues a one-time handoff code (`NIAT-XXXX`) and campus desk assignment upon verification, and confirms final item recovery.

## Tech Stack & Google Services

- **Google Gemini (`@google/genai`)**: Multimodal item analysis, semantic match scoring, verification prompt generation, and claim evaluation (with deterministic heuristic fallback when `GEMINI_API_KEY` is unset).
- **Google Cloud Run**: Containerized Node.js 20 + Express + React production server (`Dockerfile`, `PORT=8080`, `/api/health`).
- **Google Cloud Storage (`@google-cloud/storage`)**: Persistent cloud object storage for uploaded item images served securely via `/api/images/:key`.
- **Frontend**: Accessible React + TypeScript + Vite SPA with semantic HTML landmarks, skip-to-content link, keyboard-accessible dialogs, `aria-live` status regions, and WCAG AA contrast.
- **Validation & Security**: Zod request schemas, `helmet` CSP headers, magic-byte file verification, 4 MB upload cap, and strict redaction of `secretDetails` and `reporterContact` from public endpoints.

## Local Setup & Commands

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables (do not commit .env)
cp .env.example .env

# 3. Run unit and integration tests
npm test

# 4. Typecheck and build production bundle
npm run typecheck
npm run build

# 5. Start production server
npm start
```

## Google Cloud Run Deployment

```bash
# Authenticate and set project
gcloud auth login
gcloud config set project YOUR_GCP_PROJECT_ID

# Build & deploy to Cloud Run (publicly accessible)
gcloud run deploy lost-and-found-detective \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,GEMINI_MODEL=gemini-2.5-flash,GCS_BUCKET_NAME=YOUR_BUCKET_NAME" \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest"
```

## GitHub Submission Checks

Before submitting, verify single-branch hygiene and `< 10 MB` repository size:

```bash
npm run check:repo
```
