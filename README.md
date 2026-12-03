
# EcoFix Backend

## 1. Project Overview

EcoFix is a Community Service Tracking application
that allows residents to report environmental issues,
submit photos, provide GPS locations, track report
statuses and locate nearby facilities.

This backend provides REST APIs for the Flutter
mobile application and supports integration with
the Web Admin Panel.

## 2. Technologies Used

- Node.js
- Express.js
- Firebase Authentication
- Cloud Firestore
- Firebase Admin SDK
- Multer
- File-Type
- Dotenv
- Postman

## 3. Installation and Setup

Install the required dependencies:

```bash
npm install
```

Configure the .env file with the required Firebase
project settings and service account credentials.

Start the backend server:

```bash
node server.js
```

Local Base URL:

```
http://localhost:3000
```

## 4. Authentication

Protected APIs require a valid Firebase ID Token.

Request Header:

```
Authorization: Bearer YOUR_ID_TOKEN
```

Firebase Authentication handles user sign-in and
account registration.

The Express backend verifies Firebase ID Tokens
before allowing access to protected resources.

## 5. API Endpoints

| Method | Endpoint | Authentication |
|---|---|---|
| GET | /api/health | No |
| GET | /api/facilities | No |
| GET | /api/auth/me | Yes |
| POST | /api/auth/profile | Yes |
| POST | /api/reports | Yes |
| GET | /api/reports/my | Yes |
| GET | /api/reports/:id | Yes |
| POST | /api/reports/:id/image | Yes |
| GET | /api/reports/:id/image | Yes |
| GET | /api/dashboard/stats | Yes |

## 6. Request Examples

### Create User Profile

POST /api/auth/profile

Content-Type: application/json

```json
{
  "name": "EcoFix Test User"
}
```

### Submit Report

POST /api/reports

Content-Type: application/json

```json
{
  "category": "Overflowing Dustbin",
  "description": "An overflowing dustbin near the roadside.",
  "latitude": 2.287,
  "longitude": 111.83
}
```

New reports are automatically assigned the
Pending status.

### Upload Report Image

POST /api/reports/:id/image

Content-Type: multipart/form-data

- Key: image
- Type: File
- Supported formats: JPEG, PNG and WebP
- Maximum file size: 5 MB

Replace :id with the actual report ID.

### Retrieve Report Image

GET /api/reports/:id/image

A valid Firebase ID Token is required.

The API returns image content instead of JSON.

### Dashboard Statistics

GET /api/dashboard/stats

Example response:

```json
{
  "success": true,
  "statistics": {
    "totalReports": 1,
    "pending": 1,
    "inProgress": 0,
    "resolved": 0
  }
}
```

Statistics are calculated for the authenticated user.

## 7. Database Collections

### users

- name
- email
- role
- createdAt

### reports

- userId
- category
- description
- latitude
- longitude
- imageUrl
- imageFile
- imageMime
- status
- createdAt
- updatedAt

### facilities

- name
- type
- description
- latitude
- longitude
- isActive
- isDemo

## 8. Report Status

- Pending
- In Progress
- Resolved

New reports use Pending by default.

Admin status management will be integrated with
the Web Admin Panel.

## 9. Security

- Firebase ID Token verification
- Report ownership verification
- Server-controlled resident role
- Request input validation
- Image type and size validation
- Environment variable configuration
- Private credentials excluded from GitHub

## 10. Development Status

- [x] Backend server setup
- [x] Firebase Firestore connection
- [x] Firebase authentication verification
- [x] User profile creation and retrieval
- [x] Report submission and retrieval
- [x] Image upload and retrieval
- [x] Dashboard statistics
- [x] Facility data retrieval
- [ ] Flutter login and registration integration
- [ ] Flutter frontend integration
- [ ] Web Admin integration
- [ ] Final security and integration testing

## 11. Current Limitations

This backend is currently a development prototype.

Images are stored locally in the uploads directory.
Cloud Firestore stores the report information and
image reference.

Image requests require authentication.

The localhost address is only suitable for local
development. Other devices require an accessible
backend address.

Never upload Firebase service account private keys,
.env files, passwords or authentication tokens
to GitHub.
