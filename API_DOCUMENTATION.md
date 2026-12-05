# EcoFix Backend API Documentation

## 1. General Information

Project: EcoFix

Domain: Community Service Tracking

API Type: REST API

Data Format: JSON, except for image upload and retrieval.

Production Base URL:

https://ecofix-backend.onrender.com

Local Development Base URL:

http://localhost:3000

The production backend is hosted on Render.
The free instance may experience a cold start
after a period of inactivity.

## 2. Authentication

EcoFix uses Firebase Authentication.

The Flutter application should authenticate users
through the Firebase Authentication SDK.

After successful authentication, the application
must obtain the Firebase ID token and include it
in protected API requests.

Required HTTP header:

```text
Authorization: Bearer YOUR_FIREBASE_ID_TOKEN
```

For JSON requests:

```text
Content-Type: application/json
```

Firebase ID tokens expire periodically.
The frontend should obtain or refresh the token
through the Firebase Authentication SDK.

Firebase Admin credentials and Cloudinary secrets
must never be included in frontend applications.

## 3. API Endpoint Summary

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

## 4. Backend Health Check

Method: GET

Endpoint: /api/health

Authentication: Not required

Request Body: None

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "message": "EcoFix Backend is running!"
}
```

Purpose:

Checks whether the backend server is running.

## 5. Get Facilities

Method: GET

Endpoint: /api/facilities

Authentication: Not required

Request Body: None

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "count": 1,
    "facilities": [
        {
            "id": "FACILITY_ID",
            "name": "Demo Recycling Centre",
            "type": "recycling_center",
            "description": "Test facility for EcoFix",
            "latitude": 2.287,
            "longitude": 111.83,
            "isActive": true,
            "isDemo": true
        }
    ]
}
```

Purpose:

Retrieves active community facilities for the
facility locator feature.

The current endpoint retrieves up to 50 active
facilities.

The current facility dataset contains demonstration
data and should not be treated as verified
real-world facility information.

## 6. Create User Profile

Method: POST

Endpoint: /api/auth/profile

Authentication: Required

Content-Type: application/json

Request Body:

```json
{
    "name": "EcoFix Test User"
}
```

Validation:

- Name must contain 2 to 80 characters.
- A valid Firebase ID token is required.
- The authenticated account must have an email.
- The default user role is resident.
- Duplicate user profiles are not allowed.

Success Status: 201 Created

Example Response:

```json
{
    "success": true,
    "message": "User profile created successfully",
    "user": {
        "uid": "FIREBASE_USER_ID",
        "name": "EcoFix Test User",
        "email": "user@example.com",
        "role": "resident"
    }
}
```

Possible Error Codes:

- 400 Bad Request
- 401 Unauthorized
- 409 Conflict
- 500 Internal Server Error

Purpose:

Creates a Firestore user profile after successful
Firebase account registration.

## 7. Get Authenticated User

Method: GET

Endpoint: /api/auth/me

Authentication: Required

Request Body: None

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "message": "Authenticated user",
    "user": {
        "uid": "FIREBASE_USER_ID",
        "email": "user@example.com",
        "profile": {
            "name": "EcoFix Test User",
            "email": "user@example.com",
            "role": "resident"
        }
    }
}
```

Additional profile fields, such as creation
timestamps, may also be returned.

The profile may be null if the authenticated user
has not created a Firestore profile.

Purpose:

Retrieves the authenticated user's identity
and profile information.

## 8. Submit Report

Method: POST

Endpoint: /api/reports

Authentication: Required

Content-Type: application/json

Request Body:

```json
{
    "category": "Blocked Drain",
    "description": "A blocked drain near the roadside.",
    "latitude": 2.287,
    "longitude": 111.83
}
```

Validation:

- Category: 2 to 80 characters.
- Description: 10 to 1000 characters.
- Latitude: -90 to 90.
- Longitude: -180 to 180.
- GPS coordinates must be valid numbers.

The report owner is determined from the
authenticated Firebase user.

The initial report status is Pending.

Success Status: 201 Created

Example Response:

```json
{
    "success": true,
    "message": "Report submitted successfully",
    "reportId": "REPORT_ID",
    "status": "Pending"
}
```

The frontend must retain the returned reportId
for subsequent image upload and report retrieval.

Possible Error Codes:

- 400 Bad Request
- 401 Unauthorized
- 500 Internal Server Error

## 9. Get My Reports

Method: GET

Endpoint: /api/reports/my

Authentication: Required

Request Body: None

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "count": 1,
    "reports": [
        {
            "id": "REPORT_ID",
            "userId": "FIREBASE_USER_ID",
            "category": "Blocked Drain",
            "description": "A blocked drain near the roadside.",
            "latitude": 2.287,
            "longitude": 111.83,
            "imageUrl": null,
            "status": "Pending",
            "createdAt": "2026-12-05T06:00:00.000Z",
            "updatedAt": "2026-12-05T06:00:00.000Z"
        }
    ]
}
```

Purpose:

Retrieves up to 50 reports belonging to the
authenticated user.

The report order should not be assumed unless
explicitly implemented by the backend.

## 10. Get Report Details

Method: GET

Endpoint: /api/reports/:id

Authentication: Required

Request Body: None

Replace :id with the actual report ID.

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "report": {
        "id": "REPORT_ID",
        "userId": "FIREBASE_USER_ID",
        "category": "Blocked Drain",
        "description": "A blocked drain near the roadside.",
        "latitude": 2.287,
        "longitude": 111.83,
        "imageUrl": null,
        "status": "Pending",
        "createdAt": "2026-12-05T06:00:00.000Z",
        "updatedAt": "2026-12-05T06:00:00.000Z"
    }
}
```

Only the report owner can access the report
through this resident API.

Possible Error Codes:

- 401 Unauthorized
- 404 Not Found
- 500 Internal Server Error

## 11. Upload Report Image

Method: POST

Endpoint: /api/reports/:id/image

Authentication: Required

Content-Type: multipart/form-data

Form Data:

| Field | Type | Required |
|-------|------|----------|
| image | File | Yes |

Supported Image Formats:

- JPEG
- PNG
- WebP

Maximum File Size:

5 MB (5,242,880 bytes).

Only the report owner can upload an image
to the report.

The frontend must first submit the report
and obtain its report ID before uploading
the associated image.

Allow the HTTP client to generate the multipart
Content-Type header and boundary automatically.

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "message": "Image uploaded successfully",
    "reportId": "REPORT_ID",
    "imageUrl": "/api/reports/REPORT_ID/image"
}
```

The image is stored in Cloudinary and its
associated reference is stored in Firestore.

Possible Error Codes:

- 400 Bad Request
- 401 Unauthorized
- 404 Not Found
- 413 Payload Too Large
- 500 Internal Server Error

## 12. Get Report Image

Method: GET

Endpoint: /api/reports/:id/image

Authentication: Required

Request Body: None

Success Status: 200 OK

Response:

Image binary data.

The response contains the appropriate image
Content-Type, such as:

- image/jpeg
- image/png
- image/webp

The frontend must attach the Firebase ID token
when requesting the image.

The imageUrl returned by the backend is a
relative API path.

Example Full Image URL:

https://ecofix-backend.onrender.com/api/reports/REPORT_ID/image

Images cannot be accessed through this endpoint
by unauthenticated users or other residents.

The frontend should not use an unauthenticated
Cloudinary URL to display protected report images.

## 13. Get Dashboard Statistics

Method: GET

Endpoint: /api/dashboard/stats

Authentication: Required

Request Body: None

Success Status: 200 OK

Example Response:

```json
{
    "success": true,
    "statistics": {
        "totalReports": 2,
        "pending": 2,
        "inProgress": 0,
        "resolved": 0
    }
}
```

Purpose:

Retrieves report statistics belonging to
the authenticated user.

The frontend should use these values to
populate the Home Dashboard.

## 14. Report Status Definitions

| Status | Description |
|--------|-------------|
| Pending | Report submitted and awaiting review |
| In Progress | Report is being processed |
| Resolved | Report has been completed |

Residents cannot change report status through
the current resident API endpoints.

Administrative status management will be
handled through separate authorised admin APIs.

## 15. Error Response Format

Example:

```json
{
    "success": false,
    "message": "Report not found"
}
```

Common HTTP Status Codes:

| Code | Description |
|------|-------------|
| 200 | Request successful |
| 201 | Resource created successfully |
| 400 | Invalid request data |
| 401 | Missing or invalid authentication |
| 404 | Resource not found or not accessible |
| 409 | Duplicate resource |
| 413 | Uploaded file exceeds size limit |
| 500 | Internal server error |

## 16. Frontend Integration Workflow

### User Registration

1. Register through Firebase Authentication.
2. Obtain the Firebase ID token.
3. Call POST /api/auth/profile.
4. Retrieve the user profile.
5. Navigate to the Home Dashboard.

### User Login

1. Sign in through Firebase Authentication.
2. Obtain the Firebase ID token.
3. Call GET /api/auth/me.
4. Call GET /api/dashboard/stats.
5. Navigate to the Home Dashboard.

### Report Submission

1. Enter report category and description.
2. Obtain GPS coordinates.
3. Call POST /api/reports.
4. Obtain the returned reportId.
5. Upload an image if selected.
6. Refresh My Reports and Dashboard Statistics.

If report creation succeeds but image upload
fails, retain the reportId and allow the user
to retry the image upload.

Do not create a duplicate report when retrying
the image upload.

### My Reports

1. Obtain a valid Firebase ID token.
2. Call GET /api/reports/my.
3. Display the returned reports.
4. Retrieve individual report details when selected.
5. Load protected report images using authentication.

### Facility Locator

1. Call GET /api/facilities.
2. Retrieve facility coordinates.
3. Display facilities on the map.
4. Calculate the nearest facility using the
   user's current location.

Demonstration facilities must be identified
as test data.

## 17. Frontend Implementation Notes

- Use the deployed Render backend URL.
- Use Firebase Authentication for login.
- Attach a valid ID token to protected requests.
- Handle expired authentication tokens.
- Display loading and error states.
- Handle network failures and backend cold starts.
- Validate report inputs before submission.
- Validate image format and size.
- Keep cached data separated by authenticated user.
- Refresh cached data after successful API requests.
- Clear or isolate private cached data on logout.
- Do not expose backend credentials.
- Do not blindly retry report creation requests
  after uncertain network failures.

## 18. Team Responsibilities

Member 1 - Flutter Frontend A

- Firebase Authentication integration
- User registration and login
- User profile integration
- Home Dashboard integration
- Dashboard statistics integration

Member 2 - Flutter Frontend B

- Report submission integration
- Report retrieval integration
- Report details integration
- Image upload and retrieval integration
- Facility locator integration
- SQLite offline caching

Member 3 - Backend and Database

- REST API development
- Firebase and Firestore integration
- Cloudinary image storage
- Authentication and data validation
- Backend deployment
- Frontend API integration support
- API testing and troubleshooting
- End-to-end integration testing

Member 4 - Web Admin and Backend

- Web Admin integration
- Administrative authentication and authorisation
- Report management
- Report status management
- Facility management
- Notification features

## 19. Current API Status

The resident backend APIs have been deployed
to Render and tested using Postman.

Completed:

- Backend health check
- Firebase authentication verification
- Profile creation and retrieval
- Report submission and retrieval
- Cloudinary image upload and retrieval
- Dashboard statistics
- Facility information retrieval
- Input validation
- Authentication and ownership testing

Pending:

- Flutter frontend integration
- Web Admin APIs and integration
- Verified real-world facility data
- Final end-to-end system testing

The current backend is intended for academic
development and testing.

## 20. Backend Repository

GitHub:

https://github.com/andycheng0515/EcoFix-Backend

Backend and Database Developer:

Andy Cheng Jing Loong (Member 3)

University of Technology Sarawak (UTS)

CSS3344 Mobile Application Development

CSS3453 IT Project Management