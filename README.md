# BazaarBol

BazaarBol is a MERN-stack application for collaborative meal planning, grocery management, and household expense sharing.

## Tech Stack

- **Frontend:** React.js, Vite, JavaScript, Tailwind CSS
- **Backend:** Node.js, Express.js
- **Database:** MongoDB, Mongoose

## Project Structure

```text
bazaarboll/
├── client/                 # React + Vite frontend
│   ├── src/
│   │   ├── components/     # Shared UI & route guards
│   │   ├── context/        # Authentication state context
│   │   ├── pages/          # Auth & household pages
│   │   ├── services/       # API client utilities
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── server/                 # Node.js + Express backend
│   ├── src/
│   │   ├── config/         # Environment & MongoDB setup
│   │   ├── controllers/    # Route handlers
│   │   ├── middleware/     # Auth, household auth & error middleware
│   │   ├── models/         # Mongoose schemas (User, Household)
│   │   ├── routes/         # API route definitions
│   │   ├── utils/          # Token, invite code & validation utilities
│   │   ├── app.js          # Express application setup
│   │   └── server.js       # HTTP server entry point
│   ├── tests/              # Auth & household authorization tests
│   ├── .env.example
│   └── package.json
├── .gitignore
└── README.md
```

## Prerequisites

- Node.js (v18+ recommended)
- npm
- A MongoDB connection string (local MongoDB or MongoDB Atlas)

## Environment Setup

### Backend (`server/.env`)

Copy `server/.env.example` to `server/.env` and fill in your values:

```env
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:5173
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/<database>?retryWrites=true&w=majority
JWT_SECRET=<replace_with_a_long_random_secret>
JWT_EXPIRES_IN=7d
```

### Frontend (`client/.env`)

Copy `client/.env.example` to `client/.env`:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

## Installation

Install dependencies independently in both `server` and `client`:

```bash
# Install backend dependencies
cd server
npm install

# Install frontend dependencies
cd ../client
npm install
```

## Running the Applications

Run the backend and frontend in separate terminals:

### Start Backend

```bash
cd server
npm run dev
```

For production start:

```bash
cd server
npm start
```

The API server runs at `http://localhost:5000` by default.
Health check endpoint: `GET http://localhost:5000/api/health`

Run backend tests:

```bash
cd server
npm test
```

### Start Frontend

```bash
cd client
npm run dev
```

The Vite dev server runs at `http://localhost:5173` by default.

To create a production build:

```bash
cd client
npm run build
```
