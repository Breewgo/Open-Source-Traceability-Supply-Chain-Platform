<div align="center">

# Complete Traceability from Raw Resources to Product

A web application that provides complete traceability from raw resources to the final product, ensuring transparency and accountability in the supply chain. Provides Consumer, Employee, and Administrator unique dashboards to manage the whole process requiring no additional applications.

</div>


## Overview

Many farm companies utilize spreadsheets, clipboards, and other crude ways to manage their production cycle. As you scale up production managing raw resources, intermediary products, and final products can prove to be a nightmare. Manual entries can be prone to human error and other small issues that employees may waste a great deal of time fixing.

The project utilizes Next.js for the frontend and Supabase for the backend and database. We use Expo to get UI elements for mobile devices and both Next.js and Expo uses react. We will use a PWA (serwist worker) for Next.js to port these to mobile devices.

### Goals

The goal of this traceability system is to develop a web application that farm companies utilize to manage their production cycle from raw resources to the final project. As well as creating foolproof ways to check and finalize inputted data on the go to ensure that the data is accurate and up to date.

### Features

- [x] User Account Creation
- [ ] Employee Login and Password Reset
- [ ] Friendly UI for Administrator to Create Traceability
- [ ] Role-Based Data Access
- [ ] View and Search for Users
- [ ] Local Cache
- [ ] Offline Scanning and Syncing
- [ ] Item Registration and QR Generation
- [ ] Linking of Items
- [ ] Customer Trace Lookup

- [ ] Status Page for Administrators
- [ ] Employee Help Button
- [ ] Product Timeline Lookup
- [ ] Data Export

- [ ] Product Issue Report
- [ ] Administrator Product Form Viewer

### Software Stack / Technologies Used

- Language: JavaScript/TypeScript
- Framework: React, Next.js
- Database: PostgreSQL (vis Supabase)
- Backend/Authentication: Supabase
- Local Storage: IndexedDB
- Service Worker: Serwist

## Quickstart

To be determined at this point in time.

### Instructions

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.


Create an initial branch (e.g., `setup`), never commit directly to `main` (unless instructed). 
Open an Issue for each lab / feature before starting work.
Use Pull Requests to merge changes (each PR should reference at least one Issue).

## Structure

### Repository Layout
> Layout not yet confirmed; will be updated as the project develops.

### Definition of Passing
A pull request is ready to merge when:
- It references at least one open Issue
- `npm run lint` passes with no errors
- `npm run build` completes successfully
- All tests pass (`npm test`)
- New features include tests, keeping coverage at or above 70%
- At least one teammate has reviewed and approved it
- No secrets or credentials are committed

## Coding & Collaboration Conventions

- Use semantic commit messages (see `CONTRIBUTING.md` for full details).
- Open an Issue for every distinct unit of work (lab task, feature, bug, refactor, research).
- Create branches from `main` named after the Issue: `<type>/short-kebab` (e.g., `feat/scheduler-phase1`).
- Commit changes incrementally with semantic commit messages.
- Open a Pull Request early (draft) and link the Issue.
- Request peer review (if required) before merging.
- Squash merge or rebase to keep `main` linear (unless told otherwise).
- Use PascalCase for components (TreeDashboard.tsx).
- Use camelCase for variables and functions (getTreeData).
- Use UPPER_SNAKE_CASE for constants (MAX_RETRIES).
- Use functional React components instead of class components.
- Keep components small, reusable, and focused.
- Use React hooks for state management.
- Use Linters for code quality and formatting.
- Separate database logic from UI components.
- Handle loading, errors, and offline states.
- Never commit API secrets or sensitive credentials.
