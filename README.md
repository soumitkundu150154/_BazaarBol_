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
│   │   ├── middleware/     # Error & request middleware
│   │   ├── routes/         # API route definitions
│   │   ├── app.js          # Express application setup
│   │   └── server.js       # HTTP server entry point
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
