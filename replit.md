# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Invoice Scanner - نظام ذكي لقراءة وتحليل الفواتير.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **AI**: OpenAI (Replit AI Integrations) - gpt-5.2 vision for invoice OCR
- **File upload**: multer (multipart/form-data)
- **Frontend**: React + Vite, TanStack Query, Wouter, Tailwind CSS, shadcn/ui

## Features

- Upload invoice images (JPEG, PNG, WebP) or PDFs
- AI-powered OCR using gpt-5.2 vision model with a multi-step pipeline:
  - Step 1: Data cleaning (OCR error correction, Arabic numeral normalization)
  - Step 2: Date normalization to YYYY-MM-DD (handles all formats including Arabic dates)
  - Step 3: Suggested classification (SHOP/ITEMIZED) — user can override
  - Step 4: Logical validation — checks total ≈ items sum + VAT, flags unusual VAT rates
  - Step 5: Structured confidence scoring (0–100) based on clarity, completeness, math consistency
- `validationNotes` and `vatRate` returned in analysis response; backend also cross-validates independently
- Validation warnings shown prominently on the review page before saving
- Supports Arabic and English invoices
- Manual editing of all extracted fields before saving
- Automatic internal numbering (INV-YYYY-NNNN) per year
- Invoice list with filtering by year and type
- Dashboard with spending statistics and charts
- Full CRUD operations on invoices

## Database Schema

- `invoices` table: id, internal_number, supplier, trn, invoice_number, date, total, vat, currency, type, year, confidence_score, created_at
- `invoice_items` table: id, invoice_id, item_name, quantity, price, vat

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Environment Variables

- `AI_INTEGRATIONS_OPENAI_BASE_URL` — OpenAI proxy base URL (Replit AI Integrations)
- `AI_INTEGRATIONS_OPENAI_API_KEY` — OpenAI proxy API key (Replit AI Integrations)
- `DATABASE_URL` — PostgreSQL connection string

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
