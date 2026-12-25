# Odin Book Backend

Express + Prisma API for the Odin Book real-time social platform.

## Stack

- Express
- Prisma
- PostgreSQL
- JWT auth
- Cloudinary uploads

## Features

- Register, login, and token verification
- Home feed, replies, reposts, likes, and bookmarks
- Follow/unfollow users
- Notifications
- Profile edits with avatar and banner uploads
- Modular backend structure under `src/`

## Scripts

```bash
npm install
npm run devStart
```

Other scripts:

```bash
npm run start
npm run migrate
npm run delete:user -- @handler
npm run delete:posts -- @handler
```

## Environment Variables

Create a `.env` file with:

```env
DATABASE_URL=postgresql://...
JWT_SECRET=your-secret
CLIENT_URL=http://localhost:5173
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
```

## API Routes

- `GET /` health check
- `POST /api/auth/login`
- `POST /api/auth/register`
- `GET /api/auth/verify-token`
- `GET /api/post`
- `POST /api/post`
- `POST /api/post/:postId/likes`
- `POST /api/post/:postId/reposts`
- `POST /api/post/:postId/bookmarks`
- `GET /api/post/:postId/replies`
- `GET /api/post/user/:handler`
- `DELETE /api/post/:postId/delete`
- `GET /api/user`
- `GET /api/user/notifications`
- `POST /api/user/notifications`
- `POST /api/user/:userId/follow`
- `POST /api/user/edit`

## Project Structure

```text
src/
  config/
  db/
  lib/
  middleware/
  modules/
    auth/
    posts/
    users/
  routes/
  app.js
  server.js
scripts/
```
