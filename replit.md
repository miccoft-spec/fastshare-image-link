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
- AI-powered OCR using GPT-4o vision model to extract invoice data
- Supports Arabic and English invoices
- Auto-classification: SHOP (simple receipt) or ITEMIZED (detailed invoice with line items)
- Manual editing of extracted fields before saving
- Confidence score display for each extraction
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
