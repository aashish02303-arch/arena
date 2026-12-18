# Fire Arena

## Run it
1. Install Node.js (v18+) and have MongoDB ready (local, or a free Atlas cluster).
2. In this folder: `npm install`
3. Copy `.env.example` to `.env` and set `MONGO_URI` and `JWT_SECRET`.
4. `npm run dev`, then open http://localhost:5000

## Pages
- `/` main site (prototype)
- `/auth.html` log in and sign up (`/auth.html#signup` opens the sign up tab)

## API
- POST `/api/auth/signup`  fullName, username, email, password, ffUid (optional), agreeTerms
- POST `/api/auth/login`   identifier (email or username), password
- GET  `/api/auth/me`      current user
- POST `/api/auth/logout`
- GET  `/api/auth/check-username?u=name`
