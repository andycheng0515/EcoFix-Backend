# EcoFix Backend

## 1. Project Overview

EcoFix is a community service tracking application
designed to help residents report and track community
and environmental issues in selected areas of Sibu,
Sarawak, Malaysia.

The backend provides REST APIs for user authentication,
report submission, report retrieval, image storage,
dashboard statistics, and facility information.

## 2. Technology Stack

- Node.js
- Express.js
- Firebase Authentication
- Firebase Cloud Firestore
- Firebase Admin SDK
- Cloudinary
- Multer
- Render
- Postman
- GitHub

## 3. Cloud Deployment

The EcoFix Backend is hosted on Render.

Base URL:

https://ecofix-backend.onrender.com

Health Check:

https://ecofix-backend.onrender.com/api/health

The cloud backend allows authorised clients to access
the REST APIs without running the backend locally.

The Render free instance may experience a cold start
after a period of inactivity.

## 4. Backend Features

- Firebase user authentication
- User profile creation and retrieval
- Community issue report submission
- Personal report retrieval
- Individual report details
- Secure report image upload and retrieval
- Cloudinary cloud image storage
- Dashboard report statistics
- Facility information retrieval
- Input validation
- Report ownership verification
- Image format and file size validation

## 5. Project Structure

```text
EcoFix-Backend/
├── config/
│   ├── firebase.js
│   └── cloudinary.js
├── middleware/
│   ├── verifyToken.js
│   └── uploadImage.js
├── routes/
│   ├── authRoutes.js
│   ├── dashboardRoutes.js
│   ├── facilityRoutes.js
│   └── reportRoutes.js
├── services/
│   └── imageStorage.js
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── README.md
└── server.js
```

## 6. Database Structure

Firebase Cloud Firestore is used as the database.

Main collections:

### Users

Stores user profile information, including the user's
name, email, role and account creation date.

### Reports

Stores community issue reports, including report
category, description, GPS coordinates, user ID,
image information, status and timestamps.

Report statuses:

- Pending
- In Progress
- Resolved

### Facilities

Stores facility information, including facility name,
type, description, GPS coordinates and availability
status.

The current facility dataset includes demonstration
data for development and testing.

## 7. REST API Endpoints

| Method | Endpoint | Authentication |
|--------|----------|----------------|
| GET | /api/health | No |
| GET | /api/facilities | No |
| POST | /api/auth/profile | Yes |
| GET | /api/auth/me | Yes |
| POST | /api/reports | Yes |
| GET | /api/reports/my | Yes |
| GET | /api/reports/:id | Yes |
| POST | /api/reports/:id/image | Yes |
| GET | /api/reports/:id/image | Yes |
| GET | /api/dashboard/stats | Yes |

## 8. Authentication

Protected API endpoints require a valid Firebase
ID token.

Include the token in the HTTP request header:

```text
Authorization: Bearer YOUR_FIREBASE_ID_TOKEN
```

User sign-in is handled through Firebase Authentication.

The backend verifies Firebase ID tokens using the
Firebase Admin SDK.

Users can only access reports and report images
that belong to their own accounts through the
resident API endpoints.

## 9. Image Storage

Report images are stored in Cloudinary.

Supported image formats:

- JPEG
- PNG
- WebP

Maximum file size: 5 MB.

Images are uploaded using multipart/form-data with
the field name "image".

Report image references are stored in Firestore.
Protected images are retrieved through the backend
after authentication and ownership verification.

## 10. Local Installation

Clone or download this repository.

Install the project dependencies:

```bash
npm ci
```

Create a local .env file based on .env.example.

Configure the required Firebase and Cloudinary
credentials securely.

Start the backend:

```bash
node server.js
```

Default local backend URL:

http://localhost:3000

Local health check:

http://localhost:3000/api/health

## 11. Environment Variables

The backend requires the following configuration
for local development:

```env
PORT=3000
FIREBASE_PROJECT_ID=your_firebase_project_id
GOOGLE_APPLICATION_CREDENTIALS=path_to_credentials
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

For cloud deployment, sensitive credentials are
configured securely through Render environment
variables and secret files.

Never commit actual credentials to GitHub.

## 12. Security Measures

- Firebase ID token verification
- Protected API endpoints
- Report ownership verification
- Image ownership verification
- Required field validation
- GPS coordinate validation
- Image format and content validation
- Maximum image file size enforcement
- Secure cloud credential management
- Authenticated Cloudinary image delivery

## 13. API Testing

The backend has been tested using Postman in both
local and cloud environments.

Functional testing includes:

- Backend health check
- Facility information retrieval
- User authentication
- User profile creation
- Duplicate profile validation
- Report submission
- Personal report retrieval
- Report details retrieval
- Image upload
- Image retrieval
- Dashboard statistics

Security and validation testing includes:

- Missing authentication token
- Invalid authentication token
- Incomplete report submission
- Invalid GPS coordinates
- Non-existent report
- Unsupported file format
- Oversized image
- Unauthorised report access
- Unauthorised image access
- User-specific dashboard statistics
- Unauthenticated Cloudinary image access

The planned backend API and security tests have
passed during development testing.

## 14. Current Development Status

Completed:

- Backend REST API development
- Firebase Authentication integration
- Firestore database integration
- Cloudinary image storage integration
- Local backend testing
- GitHub source code management
- Render cloud deployment
- Online functional testing
- Online security and ownership testing

Pending:

- Detailed API documentation
- Flutter frontend integration
- Web Admin integration
- Verified real-world facility data
- Final integrated system testing

## 15. Academic Project

Project Name: EcoFix

Project Domain: Community Service Tracking

Institution: University of Technology Sarawak (UTS)

Related Courses:

- CSS3344 Mobile Application Development
- CSS3453 IT Project Management

Backend and Database Developer:

Andy Cheng Jing Loong (Member 3)

This project is developed for academic purposes.
It is not currently an official municipal reporting
platform.