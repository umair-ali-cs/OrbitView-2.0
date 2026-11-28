# OrbitView 2.0

A full-stack, YouTube-style video sharing platform. Users can create channels, upload videos and Shorts, watch and search content, and engage through likes, comments and subscriptions. Uploads are checked automatically for content that is unsuitable for all audiences.

Built as the semester project for **Web Engineering (CSC-352)** at Sukkur IBA University.

- **Live site:** `https://orbitview-2-0.onrender.com/`
- **Repository:** `https://github.com/umair-ali-cs/OrbitView-2.0`

---

## Features

**Accounts and settings**
- Sign up and log in with JWT-based authentication
- Protected routes for actions that need a logged-in user
- Settings page; old tokens are revoked when the password is changed

**Channels**
- Create and edit a channel with avatar and cover image
- Unique `@handle` for every channel
- Channel page with Videos, Shorts and About tabs

**Videos and Shorts**
- Upload videos and Shorts, stored on Cloudinary
- Home feed with category chips and a Load more button
- Search with a results list
- Watch page with view counting, recommended (up next) videos, and edit/delete for the owner
- Vertical Shorts player

**Engagement and library**
- Like and dislike videos (counts kept consistent with database transactions)
- Comments
- Subscribe to channels, with a subscriptions feed and a sidebar list of subscribed channels
- Watch history and liked videos

**Security and moderation**
- Rate limiting and security headers
- Centralized error handling
- Automatic upload moderation: Amazon Rekognition video moderation (Cloudinary add-on) for videos, and the OpenAI Moderation API for text and images, with `pending`, `approved` and `rejected` statuses

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript (no framework) |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas, accessed with Mongoose |
| Media storage | Cloudinary (uploads handled with Multer) |
| Moderation | Cloudinary Amazon Rekognition Video Moderation, OpenAI Moderation API |
| Authentication | JWT |
| Deployment | Render, with GitHub |

---

## How It Works

```
Browser (public/)  →  API client  →  Express routes  →  middleware  →  Mongoose models  →  MongoDB Atlas
                                                           │
                                                           └→ Cloudinary (files)  →  moderation webhook  →  video status
```

1. The browser loads one HTML shell; a client-side router swaps pages (home, search, watch, Shorts, channel, library, settings).
2. Every page talks to the server through a single API client, which attaches the JWT.
3. Each request goes through routes and middleware (authentication, rate limiting, uploads) before the models touch the database.
4. Files are sent to Cloudinary; only their URLs are stored in MongoDB.
5. A new video is saved as `pending`. When Cloudinary finishes moderation, a webhook updates it to `approved` or `rejected`.

---

## Project Structure

```
server.js        Application entry point
config/          Database and Cloudinary configuration
models/          Mongoose schemas (users, channels, videos, comments, reactions, subscriptions)
routes/          API endpoints: auth, channels, videos, engagement, library, settings
middleware/      JWT authentication, uploads, security headers, rate limiting, error handler
public/          Frontend: HTML shell, stylesheets, API client, router, auth modal, page scripts
test.http        Saved API requests for testing the backend
.env             Secrets (not committed)
```

> Adjust folder names above if your repository differs.

---

## Getting Started

### Prerequisites

- Node.js 18 or newer
- A MongoDB Atlas cluster (or any MongoDB connection string)
- A Cloudinary account (with the Amazon Rekognition Video Moderation add-on enabled for video moderation)
- An OpenAI API key (for text and image moderation)

### Installation

```bash
git clone https://github.com/umair-ali-cs/OrbitView-2.0
cd OrbitView-2.0
npm install
```

### Environment variables

Create a `.env` file in the project root. **Never commit this file.**

```env
PORT=
MONGODB_URI=
JWT_SECRET=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
OPENAI_API_KEY=
```

| Variable | Purpose |
|---|---|
| `PORT` | Port the server listens on |
| `MONGODB_URI` | MongoDB Atlas connection string |
| `JWT_SECRET` | Secret used to sign login tokens |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary credentials |
| `OPENAI_API_KEY` | OpenAI Moderation API key |

> Use the exact variable names your `config/` files read. Update this table if they differ.

### Run

```bash
npm start
```

Then open the address shown in the terminal.

---

## Testing the API

The `test.http` file contains saved requests for the backend (authentication, videos, engagement and more). Open it in VS Code with the REST Client extension and send the requests in order, or import the same requests into Postman.

---

## Deployment (Render)

1. Push the project to GitHub.
2. On Render, create a new **Web Service** from the repository.
3. Build command: `npm install`. Start command: `npm start`.
4. Add every variable from the table above in the service's environment settings.
5. In MongoDB Atlas, allow network access from Render (Network Access → add the allowed IP range).
6. For video moderation, set the Cloudinary moderation notification URL to your deployed backend's webhook endpoint.

Pushing to the connected branch redeploys the site.

---

## Screenshots

| Home | Watch page |
|---|---|
| ![Home feed](docs/screenshots/home.png) | ![Watch page](docs/screenshots/watch.png) |

| Shorts | Channel |
|---|---|
| ![Shorts player](docs/screenshots/shorts.png) | ![Channel page](docs/screenshots/channel.png) |

| Upload | Subscriptions |
|---|---|
| ![Upload page](docs/screenshots/upload.png) | ![Subscriptions page](docs/screenshots/subscriptions.png) |

| Liked Videos | Watch History |
|---|---|
| ![Liked videos](docs/screenshots/liked.png) | ![Watch history](docs/screenshots/history.png) |

| Settings | |
|---|---|
| ![Settings](docs/screenshots/settings.png) | |

## Authentication

| Login | Sign Up |
|---|---|
| ![Login page](docs/screenshots/login.png) | ![Sign Up page](docs/screenshots/signup.png) |

---

## Team

| Name | CMS ID |
|---|---|
| Umair Ali | 023-24-0106 |
| Syed Saad Ali Shah | 023-24-0094 |

**Course:** Web Engineering, Sukkur IBA University
**Instructor:** Sir Nisar Ahmed Siddiqui
