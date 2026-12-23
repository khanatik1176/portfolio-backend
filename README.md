# Portfolio Backend

The REST API and content management backend for the personal portfolio of **Khan Atik Faisal**, Software Engineer.

| | |
|---|---|
| **Live API** | [khanatik-api.onrender.com/api/ping](https://khanatik-api.onrender.com/api/ping) |
| **Live website** | [portfolio-frontend-livid-rho.vercel.app](https://portfolio-frontend-livid-rho.vercel.app/) |
| **Frontend repository** | [portfolio-frontend](https://github.com/khanatik1176/portfolio-frontend) |

---

## 1. Overview

This service stores and serves all of the portfolio's content. The public website reads from it, and the private admin panel edits it, so the site can be changed without touching code or redeploying.

It provides:

- **Content management:** sections (hero, about, skills, experience, education, projects, custom), their items, and site-wide settings such as name, biography, social links, SEO and colour theme.
- **A contact inbox:** visitors' messages are saved, emailed to the owner, and can be answered from the admin panel. The AI can draft a reply.
- **Secure administration:** password login plus passwordless email codes (OTP), password reset, and password change by code.
- **File storage:** profile photos, CVs and project screenshots in S3-compatible object storage.
- **A CV builder:** saved CVs and custom CV templates.
- **AI writing help:** project descriptions and message replies, written by an open model on Groq's free API.
- **Automatic website previews:** a screenshot of a project's live site is taken for its card.
- **Live visitor count:** how many people are viewing the landing page right now.
- **Instant publishing:** every edit tells the Next.js frontend to refresh its cached pages.

## 2. Architecture

```
┌────────────────────────┐   HTTPS / JSON   ┌──────────────────────────┐
│  Next.js frontend      │ ───────────────► │  NestJS API (this repo)  │
│  (Vercel)              │ ◄─────────────── │  (Render)                │
│  public site + admin   │   revalidation   │                          │
└────────────────────────┘                  └───┬──────┬──────┬──────┬─┘
                                                │      │      │      │
                                   Prisma ORM   │      │      │      │  HTTPS APIs
                                                ▼      ▼      ▼      ▼
                                      Neon Postgres  Neon Object  Brevo  Groq · Microlink
                                                     Storage (S3) (email) (AI)  · thum.io
```

- The **frontend** gets all public content in one request (`GET /api/portfolio`) and caches it. When content changes, the backend calls the frontend's revalidation endpoint, so the change goes live within seconds.
- **State** lives in Postgres (content, messages, users, CVs) and object storage (files). One-time login codes and the live visitor count are kept in memory on purpose. They are short-lived, and keeping them out of the database lets it scale to zero when idle.

## 3. Technology

| Area | Technology |
|---|---|
| Runtime | Node.js 24, TypeScript 6, ES modules |
| Framework | NestJS 12 (Express) |
| Database | PostgreSQL on [Neon](https://neon.com) (serverless, Singapore region) |
| ORM | Prisma 7, with the `pg` driver adapter |
| Validation | class-validator and class-transformer, through a global `ValidationPipe` |
| Authentication | Passport JWT, bcrypt password hashes, HMAC-hashed one-time codes |
| File storage | Neon Object Storage, through the AWS S3 SDK v3 |
| Email | Brevo transactional API (HTTPS), with SMTP through Nodemailer as a fallback |
| AI | Groq API (OpenAI-compatible), model `openai/gpt-oss-120b` |
| Screenshots | Microlink, with thum.io as a fallback |
| Testing | Vitest and Supertest (end-to-end, with all external services replaced by stand-ins) |
| Code quality | oxlint (type-aware), Prettier |
| Hosting | Render (web service), monitored by UptimeRobot |

## 4. Modules

| Module | Responsibility |
|---|---|
| `auth` | Password login, JWT sessions, email-code login, forgotten-password reset, password change |
| `sections` | Sections and items: create, update, reorder, show or hide. Also AI project drafts and website screenshots |
| `settings` | Site settings, profile photo and CV upload |
| `messages` | Contact form, inbox, email notifications, replies and AI reply drafts |
| `cv` | Saved CVs and custom CV templates (admin only, as they hold private contact details) |
| `media` | Library of uploaded photos and CVs. It refuses to delete files that are still in use |
| `presence` | Live count of people viewing the landing page |
| `storage` | S3 upload and delete helpers for Neon Object Storage |
| `ai` | Shared Groq client used by the writing features |
| `revalidate` | Tells the frontend to refresh its cache after every edit |
| `prisma` | Database connection |

## 5. API reference

All routes start with `/api`. 🔒 means a valid `Authorization: Bearer <token>` header is required.

### Health
| Method | Route | Description |
|---|---|---|
| GET | `/ping` | Returns `{"status":"ok"}` without touching the database. Used by uptime monitors |
| GET | `/health` | Also checks the database connection |
| GET | `/portfolio` | All public content (settings and visible sections) in one response |

### Authentication
| Method | Route | Description |
|---|---|---|
| POST | `/auth/login` | Email and password login. Returns a JWT |
| POST | `/auth/login/code` | Emails a 6-digit login code to the registered admin email |
| POST | `/auth/login/otp` | Logs in with that code |
| POST | `/auth/password/forgot` | Emails a code for resetting a forgotten password |
| POST | `/auth/password/reset` | Sets a new password with that code and logs in |
| POST 🔒 | `/auth/password/code` | Emails a code for changing the password from inside the admin |
| PATCH 🔒 | `/auth/password` | Changes the password with that code |
| GET 🔒 | `/auth/me` | The logged-in admin |

### Content
| Method | Route | Description |
|---|---|---|
| GET | `/sections` | Visible sections with their items |
| GET 🔒 | `/sections/admin` | All sections, including hidden ones |
| GET 🔒 | `/sections/:id` | One section |
| POST 🔒 | `/sections` | Create a section |
| PATCH 🔒 | `/sections/:id` | Update a section |
| DELETE 🔒 | `/sections/:id` | Delete a section and its items |
| PATCH 🔒 | `/sections/reorder` | Change the order of sections |
| POST 🔒 | `/sections/:id/items` | Add an item to a section |
| PATCH 🔒 | `/sections/items/:itemId` | Update an item |
| DELETE 🔒 | `/sections/items/:itemId` | Delete an item |
| PATCH 🔒 | `/sections/items/reorder` | Change the order of items |
| POST 🔒 | `/sections/items/draft` | AI-written project text from a short description |
| POST 🔒 | `/sections/items/preview` | Screenshot of a project's live website |
| GET | `/settings` | Public site settings |
| PATCH 🔒 | `/settings` | Update site settings |
| POST 🔒 | `/settings/avatar` | Upload a profile photo (JPEG, PNG or WebP, up to 5 MB) |
| POST 🔒 | `/settings/resume` | Upload a CV (PDF, up to 10 MB) |

### Messages
| Method | Route | Description |
|---|---|---|
| POST | `/messages` | Send a message through the contact form |
| GET 🔒 | `/messages` | Inbox |
| PATCH 🔒 | `/messages/:id/read` | Mark as read or unread |
| POST 🔒 | `/messages/:id/reply/draft` | AI-drafted reply |
| POST 🔒 | `/messages/:id/reply` | Email a reply to the sender |
| DELETE 🔒 | `/messages/:id` | Delete a message |

### Media, CVs and visitors
| Method | Route | Description |
|---|---|---|
| GET 🔒 | `/media` | All uploaded photos and CVs |
| POST 🔒 | `/media/photos`, `/media/cvs` | Upload to the library |
| DELETE 🔒 | `/media` | Delete a file that nothing uses any more |
| GET / POST / PATCH / DELETE 🔒 | `/cvs`, `/cvs/:id` | Saved CVs |
| GET / POST / PATCH / DELETE 🔒 | `/cvs/templates`, `/cvs/templates/:id` | Custom CV templates |
| GET | `/presence` | Number of people viewing the landing page |
| POST | `/presence/:id` | A landing page checks in. The id is random and anonymous |

Invalid input is rejected with `400` and a readable message. Unknown fields are refused rather than ignored.

## 6. Data model

| Model | Purpose |
|---|---|
| `User` | The admin account: email and bcrypt password hash |
| `SiteSettings` | One row: owner details, biography, social links, SEO, colour theme and image choices |
| `Section` | A block of the landing page, with a type, title, free-form `content`, order and visibility |
| `SectionItem` | An entry within a section: a project, job, skill or degree, with links, tags, dates and extra `data` |
| `ContactMessage` | A visitor's message, with its read status |
| `Cv`, `CvTemplate` | CVs and layouts from the CV builder |

Schema changes are versioned with Prisma Migrate in `prisma/migrations`. They are applied automatically each time the service starts.

## 7. Security

- **Admin routes** require a signed JWT. The secret and expiry come from the environment.
- **Passwords** are hashed with bcrypt (cost 12). New passwords must be 8–72 characters.
- **One-time codes:**
  - Only ever emailed to the registered admin address. A request can't choose where a code goes.
  - Stored as HMAC hashes and usable once.
  - Valid for 3 minutes for login and 10 minutes for reset.
  - Locked for 5 minutes after they expire or after 5 wrong tries.
  - At most one per minute and five per hour, and login codes can't be used for reset or the other way round.
- **Validation:** all input is validated and whitelisted, uploads are checked by their file contents rather than their names, and file sizes are limited.
- **CORS** allows only the configured frontend addresses.
- **Private data:** CVs and the media library are admin-only, and the public settings never include private fields.
- **Frontend PIN:** the admin area is also hidden behind a PIN gate on the frontend.

## 8. Getting started

**Requirements:** Node.js 24, a Neon (or any Postgres) database. Optionally, Brevo, Groq and Neon Object Storage accounts, all of which have free plans.

```bash
git clone https://github.com/khanatik1176/portfolio-backend.git
cd portfolio-backend
npm install                 # also generates the Prisma client
cp .env.example .env        # then fill in the values (see below)
npm run db:deploy           # create the database tables
npm run db:seed             # create the admin account and starter sections
npm run start:dev           # http://localhost:4000/api
```

## 9. Configuration

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Pooled Neon connection (`-pooler` host), used by the app |
| `DATABASE_URL_UNPOOLED` | ✅ | Direct connection, used by Prisma Migrate |
| `JWT_SECRET` | ✅ | Long random string that signs admin sessions |
| `JWT_EXPIRES_IN` | | Session length, e.g. `7d` |
| `FRONTEND_URL` | ✅ | Allowed frontend addresses, comma separated. The first one receives revalidation calls |
| `REVALIDATE_SECRET` | ✅ | Shared secret for cache revalidation. Must match the frontend |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | seed only | First admin account, used by `npm run db:seed` |
| `BREVO_API_KEY`, `BREVO_SENDER` | email | Brevo API key and a sender address verified in Brevo |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | email | SMTP alternative, used when no Brevo key is set |
| `MAIL_TO` | | Inbox for contact messages. Defaults to the site's public email |
| `GROQ_API_KEY` | AI | Free key from [console.groq.com](https://console.groq.com/keys) |
| `GROQ_MODEL` | | Overrides the AI model |
| `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | uploads | Neon Object Storage credentials (`npm run storage:setup`) |
| `PORT` | | Defaults to `4000`. Render sets it automatically |

Features with optional settings switch themselves off with a warning when their settings are missing. For example, messages are still saved when email isn't configured.

## 10. Scripts

| Command | Description |
|---|---|
| `npm run start:dev` | Development server with reload |
| `npm run build` / `npm run start:prod` | Production build and start |
| `npm run test:e2e` | End-to-end tests |
| `npm run lint` / `npm run format` | Lint and format |
| `npm run db:migrate` | Create a migration during development |
| `npm run db:deploy` | Apply migrations |
| `npm run db:seed` | Seed the admin account and starter content |
| `npm run db:studio` | Browse the database |

## 11. Testing

The end-to-end suite covers authentication and one-time codes, uploads and the media library, AI drafts, website screenshots, email sending and the live visitor count. The database, object storage, email, AI and screenshot services are all replaced by in-memory stand-ins, so the tests never touch real data or send anything.

```bash
npm run test:e2e
```

## 12. Deployment

The API runs on **Render**'s free plan in the Singapore region, next to the database. Every push to `main` deploys automatically.

| Render setting | Value |
|---|---|
| Build command | `npm ci && npm run build` |
| Start command | `npx prisma migrate deploy && node dist/main` |
| Health check path | `/api/ping` |
| Environment | the variables in section 9 |

**UptimeRobot** requests `/api/ping` every five minutes. This stops the free instance from sleeping and sends an alert email if the API stops responding. The route doesn't touch the database, so Neon can still scale to zero between real requests and stays within its free compute allowance.

Email goes through Brevo's HTTPS API, because Render's free plan blocks outgoing SMTP ports.

## 13. Project structure

```
src/
├── main.ts               bootstrap: /api prefix, CORS, validation, error filter
├── app.module.ts         module wiring
├── app.controller.ts     /ping, /health, /portfolio
├── auth/                 login, JWT, one-time codes
├── sections/             content, AI project drafts, website screenshots
├── settings/             site settings, photo and CV upload
├── messages/             contact inbox, email, AI reply drafts
├── cv/                   CV builder storage
├── media/                file library
├── presence/             live visitor count
├── storage/              object storage helpers
├── ai/                   Groq client
├── revalidate/           frontend cache refresh
└── prisma/               database service
prisma/
├── schema.prisma         data model
├── migrations/           versioned schema changes
└── seed.ts               admin account and starter content
test/                     end-to-end tests
```

## 14. License

Private project, all rights reserved. The code is shared for reference and may not be reused without permission.
