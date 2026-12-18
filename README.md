# 🛒 BazaarBol — Collaborative Meal Planning & Grocery Management

**Plan together. Shop smarter. Cook happier.**

BazaarBol is a MERN-stack web application designed to simplify collaborative meal planning, grocery management, household budgeting, and expense sharing.

It is built for people who live together — including students, hostel and PG residents, bachelors, roommates, and friends — and want to coordinate meals, manage shared groceries, track spending, and cook together.

BazaarBol also integrates AI-powered meal generation to help users turn a simple dish idea into a structured recipe with ingredients, quantities, cooking instructions, and budget-conscious alternatives.

---

## 1. Project Overview

Managing meals and shared household expenses can become complicated when multiple people live together.

People often need to:
- Decide what to cook.
- Calculate ingredient quantities.
- Prepare shopping lists.
- Track existing pantry ingredients.
- Estimate grocery expenses.
- Manage shared budgets.
- Divide expenses among household members.
- Coordinate cooking activities.

BazaarBol brings these activities together in one collaborative platform.

Instead of manually planning everything, users can generate meal ideas with AI, organize recipes into a shared meal planner, automatically generate grocery lists, estimate costs, and manage household expenses.

## 2. Key Features

### 🔐 Authentication & Household Management
- User registration and login.
- Password hashing and JWT-based authentication.
- Create a household.
- Join an existing household using an invitation code.
- View household details and members.
- Household-scoped access control to protect shared data.

### 🤖 AI-Powered Smart Meal Planner
- Generate structured recipes from natural-language dish descriptions.
- AI-generated ingredient lists and quantities.
- Step-by-step cooking instructions.
- Serving-size and meal-planning context.
- Budget-conscious ingredient alternatives.
- Support for Groq and Google Gemini providers.
- Provider selection through backend environment configuration.
- Structured AI responses validated before being used by the application.

### 🍲 Recipe Management
- Create, view, update, and manage recipes.
- Search and filter recipes.
- Organize recipes by cuisine, category, and dietary preferences.
- View ingredients and cooking instructions.
- Scale ingredient quantities according to servings.
- View recipe cost estimates.

### 📅 Collaborative Meal Planning
- Organize meals by date and meal type.
- Weekly meal planning.
- Add recipes to household meal plans.
- Update and remove planned meals.
- Scale meals based on the required number of servings.
- View estimated meal costs.

### 🥬 Pantry Management
- Maintain a household pantry inventory.
- Add, update, and remove pantry ingredients.
- Track ingredient quantities and units.
- Normalize ingredient names and measurement units.
- Account for available pantry ingredients when generating grocery requirements.

### 🛍️ Smart Grocery Management
- Generate grocery lists from selected meal plans.
- Aggregate repeated ingredients.
- Subtract available pantry quantities.
- Calculate missing ingredient quantities.
- Track grocery purchase status.
- Assign grocery items to household members.
- Handle incompatible measurement units through manual-review flags.
- Preserve unrelated grocery items when regenerating selected meal plans.

### 💰 Budget & Ingredient Cost Management
- Manage weekly and monthly household budgets.
- Calculate estimated recipe and meal-plan costs.
- Calculate missing-grocery shopping costs.
- Track estimated, pending, and purchased spending.
- Monitor remaining budget and over-budget status.
- Support ingredient price information and cost calculations.
- Provide budget-conscious alternatives with explicit user approval.

### 🤝 Expense Sharing & Settlements
- Record household expenses.
- Split expenses equally or using custom amounts.
- Calculate individual balances.
- Track amounts owed between household members.
- Create and reverse settlements.
- Maintain separate balances for different currencies.
- Validate expense splits and prevent invalid household operations.

### 👨‍🍳 Interactive Cooking Assistant
- Start a cooking session from a recipe or meal plan.
- Resume existing cooking sessions.
- Follow cooking instructions one step at a time.
- Track cooking progress.
- Scale ingredient quantities.
- Maintain ingredient checklists.
- Use multiple cooking timers.
- Complete, restart, or abandon cooking sessions.

---

## 3. Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React.js, JavaScript, Vite |
| Styling | Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB |
| ODM | Mongoose |
| Authentication | JWT, bcrypt |
| Validation | Zod and backend validation utilities |
| AI Integration | Groq API, Google Gemini API |
| Testing | Node.js test runner and backend test suites |
| Version Control | Git and GitHub |

### AI Providers

BazaarBol uses a provider-independent backend AI integration.

The application supports:
- Groq
- Google Gemini

The active provider and model are configured through backend environment variables.

The frontend communicates only with the BazaarBol backend. AI credentials remain on the server and are never exposed through frontend environment variables.

---

## 4. Application Architecture

BazaarBol follows a client-server architecture with a modular Express backend.

### High-Level Architecture

```mermaid
flowchart TD
    A[User] --> B[React Frontend]
    B --> C[API Client]
    C --> D[Express REST API]

    D --> E[Authentication Middleware]
    E --> F[Controllers]
    F --> G[Business Logic and Utilities]
    G --> H[Mongoose Models]
    H --> I[(MongoDB Atlas)]

    F --> J[AI Service]
    J --> K[Groq Adapter]
    J --> L[Gemini Adapter]
```

### Frontend

The React application provides the user interface for authentication, household management, recipes, meal planning, groceries, budgeting, expenses, and cooking sessions.

The API service layer handles communication with the Express backend.

Authentication context maintains the logged-in user's session state, while protected routes restrict access to authenticated users.

### Backend

The Express backend handles:
- REST API endpoints.
- Authentication and authorization.
- Household membership validation.
- Request validation.
- Business logic and calculations.
- Database operations.
- AI provider communication.
- Centralized error handling.

The backend separates routes, controllers, models, middleware, configuration, and utilities to keep the codebase maintainable.

### Database

MongoDB stores application data, while Mongoose provides schema definitions, validation, relationships, and database operations.

Household-related records are scoped to their corresponding household to support collaborative functionality while maintaining data isolation.

### AI Processing

The AI integration uses a common service layer with separate provider adapters.

```text
React Frontend
      |
      v
Express AI Endpoint
      |
      v
AI Service
      |
      +------ Groq Adapter
      |
      +------ Gemini Adapter
      |
      v
Structured Response Validation
      |
      v
Application Logic
```

AI-generated recipe content is validated before it is returned to the frontend.

Deterministic backend logic handles operations such as quantity scaling, grocery aggregation, pantry subtraction, expense splitting, and cost calculations rather than relying on AI for financial arithmetic.

---

## 5. Database Design

The application uses Mongoose models to represent its primary entities.

| Model | Purpose |
|---|---|
| User | Stores user account and authentication information. |
| Household | Stores household information, membership, and invitation details. |
| Recipe | Stores recipes, ingredients, instructions, servings, and dietary information. |
| MealPlan | Stores household meal schedules and associated recipes. |
| PantryItem | Tracks available household ingredients and quantities. |
| GroceryItem | Tracks required ingredients, missing quantities, assignments, and purchase status. |
| IngredientPrice | Stores ingredient price information used for cost calculations. |
| HouseholdBudget | Stores household budget limits and spending summaries. |
| Expense | Records household expenses and expense-sharing information. |
| Settlement | Records payments and settlement reversals between members. |
| CookingSession | Stores cooking progress, session state, and serving information. |

### Data Relationships

- A user can belong to a household.
- A household can have multiple members.
- Recipes can be associated with meal plans.
- Meal plans belong to households.
- Pantry items and grocery items are household-scoped.
- Household budgets track shared financial limits.
- Expenses and settlements are associated with household members.
- Cooking sessions can reference recipes and meal plans.

Compound indexes and uniqueness constraints are used where appropriate to prevent duplicate household records and grocery entries.

---

## 6. API Design

The backend exposes RESTful endpoints through Express.

The primary API areas include:

| API Area | Responsibilities |
|---|---|
| Health | Server health and availability checks. |
| Authentication | Registration, login, and user authentication. |
| Households | Household creation, joining, and member management. |
| Recipes | Recipe creation, retrieval, updating, searching, and deletion. |
| Meal Planning | Weekly meal plans and meal scheduling. |
| AI | AI-generated recipes and budget-conscious alternatives. |
| Pantry | Household ingredient inventory management. |
| Groceries | Grocery generation, updates, assignments, and purchase tracking. |
| Budgets | Budget creation, updates, and spending summaries. |
| Expenses | Expense creation, updates, and deletion. |
| Settlements | Settlement creation, history, and reversals. |
| Cooking | Cooking session creation, progress updates, and completion. |

### API and Security Practices

- JWT-based authentication for protected operations.
- Middleware-based authorization.
- Household membership checks for shared resources.
- Input validation before processing requests.
- Centralized error handling.
- Consistent HTTP status codes.
- Backend-only storage of sensitive API credentials.
- Ownership and household checks for operations that modify shared data.

**Health Check**

```http
GET /api/health
```

The endpoint can be used to verify backend availability.

**AI Meal Generation**

```http
POST /api/ai/generate-meal-plan
```

This authenticated endpoint accepts meal-generation information and returns a structured AI-generated result.

---

## 7. Project Structure

```text
bazaarboll/
│
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   │
│   ├── .env.example
│   ├── package.json
│   └── vite.config.js
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── utils/
│   │   ├── app.js
│   │   └── server.js
│   │
│   ├── tests/
│   ├── .env.example
│   └── package.json
│
├── .gitignore
└── README.md
```

*The structure above summarizes the main application directories. Refer to the repository for the complete implementation.*

---

## 8. Installation and Setup

### Prerequisites

- Node.js v18 or later.
- npm.
- MongoDB local installation or MongoDB Atlas account.
- Groq API key and/or Google Gemini API key for AI functionality.

### Step 1: Clone the Repository

```bash
git clone https://github.com/soumitkundu150154/_BazaarBol_.git
cd _BazaarBol_
```

### Step 2: Install Backend Dependencies

```bash
cd server
npm install
```

### Step 3: Configure Backend Environment

Create a `.env` file inside the `server` directory using `.env.example` as a reference.

```env
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:5173

MONGODB_URI=your_mongodb_connection_string

JWT_SECRET=your_long_random_secret
JWT_EXPIRES_IN=7d

AI_PROVIDER=groq

GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=your_groq_model

GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_gemini_model
```

Configure the AI provider and corresponding credentials you intend to use.

Never commit real API keys, database credentials, or JWT secrets to GitHub.

### Step 4: Install Frontend Dependencies

Open another terminal:

```bash
cd client
npm install
```

### Step 5: Configure Frontend Environment

Create `client/.env`:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

---

## 9. Running the Application

Start the backend and frontend in separate terminals.

### Start Backend

```bash
cd server
npm run dev
```

The backend runs at:

```text
http://localhost:5000
```

Check server health:

```text
http://localhost:5000/api/health
```

### Start Frontend

```bash
cd client
npm run dev
```

The frontend runs at:

```text
http://localhost:5173
```

### Production Build

To build the frontend:

```bash
cd client
npm run build
```

To start the backend in production mode:

```bash
cd server
npm start
```

### Run Backend Tests

```bash
cd server
npm test
```

---

## 10. Testing and Verification

Testing was performed throughout development to verify backend functionality, application logic, database operations, authorization, and frontend build integrity.

### Automated Testing

The backend test suites cover areas including:

- User registration and authentication.
- Household creation and membership authorization.
- Recipe and meal-plan operations.
- Ingredient scaling and measurement normalization.
- Pantry and grocery calculations.
- Grocery regeneration and duplicate handling.
- Budget and pricing calculations.
- AI response validation and alternative handling.
- Expense splitting and settlement calculations.
- Cooking session lifecycle and access control.

**Recorded development verification:**

| Development stage | Reported result |
|---|---|
| Authentication and household management | 8 backend tests passed |
| Recipe catalogue and meal planning | 11 backend tests passed |
| AI meal planning | 18 backend tests passed |
| Pantry and grocery management | 38 backend tests passed |
| Budget and alternatives | 44 backend tests passed |
| Expense management | 48 backend tests passed |
| Interactive cooking assistant | 49 backend tests passed across 20 test suites |

These are milestone-specific reported results, not a claim that all milestone counts should be added together as a single final test total.

### Database Integration Verification

Additional integration checks were performed against MongoDB Atlas, including:

- Database connectivity and index creation.
- Household data isolation.
- Pantry and grocery persistence.
- Grocery generation and pantry subtraction.
- Duplicate grocery handling.
- Concurrent grocery generation.
- Budget and ingredient-cost calculations.
- Expense creation and editing.
- Settlement creation and reversal.
- Cooking session persistence and authorization.

Temporary test records were cleaned up after the relevant integration checks.

### Frontend Verification

Frontend production builds were run during development to identify compilation and integration issues.

```bash
npm run build
```

### Testing Scope

Automated tests and targeted live database checks were used during development. Manual browser inspection is still necessary to validate the complete user experience across different screens and workflows.

---

## 11. Code0 Usage and AI-Assisted Development

Code0 was used as part of the development-assessment workflow to understand the repository architecture.

### Verified Code0 Activity

**Activity 1 — Initial Repository Architecture Mapping**

- Used Code0 to inspect and map the initial project structure.
- Identified the React/Vite frontend, Express backend, API client, and MongoDB/Mongoose integration points.
- Used the architecture overview to understand how the frontend communicated with the backend.
- Independently reviewed the repository structure and relevant source files to verify the generated overview.

**Outcome:** Established an initial understanding of the project architecture before expanding its functionality.

### Additional AI-Assisted Development

The broader implementation workflow also involved Antigravity and independent developer verification.

The following activities were completed using the broader AI-assisted development workflow; they are not represented as additional Code0 activities:

1. **Backend and Database Development:** Assisted implementation of Mongoose models, REST API controllers, authentication middleware, and household authorization. Verified through backend tests and database integration checks.

2. **AI Integration:** Assisted implementation of Groq and Gemini adapters, structured prompts, response validation, and provider configuration. Verified through AI endpoint tests and live provider requests.

3. **Grocery and Budget Logic:** Assisted development of ingredient normalization, pantry subtraction, grocery aggregation, pricing calculations, and budget alternatives. Verified through automated tests and targeted MongoDB Atlas checks.

4. **Expense and Cooking Workflows:** Assisted development of expense splitting, settlements, cooking-session persistence, and related frontend functionality. Verified through backend tests and database checks.

**Transparency note:** The Code0 extension's free-model usage limit was reached during development, which prevented further Code0-assisted activities. The project was continued using other development tools. Work performed using those tools is documented separately rather than attributed to Code0.

---

## 12. Known Limitations and Future Improvements

The following areas remain potential improvements:

- **Retailer price integration:** Automated cost estimates should not be confused with verified live retailer prices. Direct retailer pricing requires suitable external data sources or APIs.
- **Price coverage:** Some uncommon ingredients or measurement conversions may require estimated values or manual review.
- **Currency conversion:** Expense balances are maintained separately by currency; automatic foreign-exchange conversion is not implemented.
- **Cooking timers:** Active timers run on the client side and may not continue after the browser tab is closed.
- **Browser end-to-end testing:** A complete automated browser-based end-to-end test suite has not been established.
- **Production deployment:** Production hosting, monitoring, and deployment configuration can be expanded further.
- **Notifications:** Real-time household notifications and reminders are potential future enhancements.
- **Offline support:** The current application requires backend connectivity for its normal workflows.

---

## 13. Future Scope

Possible future enhancements include:

- Live grocery price integration with supported retailer APIs.
- Real-time household collaboration and notifications.
- Mobile application support.
- Recipe recommendations based on pantry inventory.
- Improved nutrition and dietary analysis.
- Advanced household spending analytics.
- Persistent notifications and cooking reminders.
- More comprehensive end-to-end and performance testing.

---

## 14. Author

**Soumit Kundu**

B.Tech — Computer Science and Engineering

GitHub: [soumitkundu150154](https://github.com/soumitkundu150154)

---

## 15. Project Repository

**GitHub:** [BazaarBol Repository](https://github.com/soumitkundu150154/_BazaarBol_)

Thank you for exploring BazaarBol!

*Plan together. Shop smarter. Cook happier.*