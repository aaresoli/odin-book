# Odin Book Frontend

React client for the Odin Book real-time social platform.

## Stack

- React
- Vite
- React Router
- TanStack Query
- Tailwind CSS

## Features

- JWT-based auth flow
- Protected app shell
- Infinite-scrolling feeds
- Post creation with images and GIFs
- Profile pages, bookmarks, notifications, and explore
- Feature-first source structure with shared app utilities

## Scripts

```bash
npm install
npm run dev
```

Other scripts:

```bash
npm run build
npm run lint
npm run preview
```

## Environment Variables

Create a `.env` file with:

```env
VITE_API_URL=http://localhost:3000
VITE_TOKEN=odin_book_token
VITE_GIPHY_API_KEY=your-giphy-key
```

## Project Structure

```text
src/
  app/
  features/
    auth/
    notifications/
    posts/
    social/
  shared/
```
