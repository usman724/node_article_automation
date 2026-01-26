# Wonder Backend API

Backend API for generating articles from integrated data sources (GitHub, Jira, Slack, Linear, etc.)

## Setup

1. Install dependencies:
```bash
npm install
```

2. Set environment variables (create `.env` file):
```env
# Firebase Configuration
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"notionbear-3e1e0",...}
# OR use individual vars:
FIREBASE_PROJECT_ID=notionbear-3e1e0
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-hv0ab@notionbear-3e1e0.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=notionbear-3e1e0.appspot.com

# AI Services
OPENAI_API_KEY=your_openai_api_key
ANTHROPIC_API_KEY=your_anthropic_api_key

# Server
PORT=3001
```

3. Start the server:
```bash
npm start
# or for development with auto-reload:
npm run dev
```

## API Endpoints

### POST /generate-article

Generate an article from integration data.

**Request Body:**
```json
{
  "integrations": ["github", "jira"],  // or "all" or single string
  "documentIds": ["doc1", "doc2"],     // optional, null for all
  "generateScreenshot": false,          // optional
  "articleType": "helpdesk",            // "helpdesk" | "blog"
  "userMessage": "How to set up authentication"  // optional
}
```

**Response:**
```json
{
  "success": true,
  "articleId": "article_1234567890_abc123",
  "article": "# Generated Article\n\n...",
  "metadata": {
    "title": "How to set up authentication",
    "articleType": "helpdesk",
    "integrations": ["github", "jira"],
    "documentIds": ["doc1", "doc2"],
    "researchConfidence": "HIGH",
    "screenshotsGenerated": false
  }
}
```

### GET /articles

Get all generated articles (metadata only).

**Response:**
```json
{
  "success": true,
  "count": 10,
  "articles": [
    {
      "id": "article_1234567890_abc123",
      "title": "Generated Article",
      "articleType": "helpdesk",
      "integrations": ["github"],
      "createdAt": "2026-01-26T10:00:00.000Z",
      "updatedAt": "2026-01-26T10:00:00.000Z",
      "contentPreview": "...",
      "researchConfidence": "HIGH"
    }
  ]
}
```

### GET /articles/:id

Get a specific article with full content.

**Response:**
```json
{
  "success": true,
  "article": {
    "id": "article_1234567890_abc123",
    "title": "Generated Article",
    "content": "# Full Article Content\n\n...",
    "articleType": "helpdesk",
    "integrations": ["github", "jira"],
    "researchData": {...},
    "screenshots": [],
    "createdAt": "2026-01-26T10:00:00.000Z",
    "updatedAt": "2026-01-26T10:00:00.000Z"
  }
}
```

### GET /health

Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-01-26T10:00:00.000Z",
  "firebase": "connected"
}
```

## Usage Examples

### Generate article from all GitHub data:
```bash
curl -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "integrations": "github",
    "articleType": "helpdesk",
    "userMessage": "How to use the API"
  }'
```

### Generate article from specific Jira issues:
```bash
curl -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "integrations": ["jira"],
    "documentIds": ["site1_PROJ_ISSUE-1", "site1_PROJ_ISSUE-2"],
    "articleType": "helpdesk",
    "generateScreenshot": true
  }'
```

### Generate article from all integrations:
```bash
curl -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "integrations": "all",
    "articleType": "blog",
    "userMessage": "Latest features and updates"
  }'
```

## Architecture

1. **Data Fetching**: Fetches data from Firebase `editor_anycollectionname` collection based on integration sources
2. **Research Phase**: Analyzes and synthesizes data from different integrations
3. **Article Generation**: Uses Claude (Anthropic) to generate well-formatted articles
4. **Screenshot Generation**: Optional screenshot capture (placeholder implementation)
5. **Storage**: Saves generated articles to Firebase `generated_articles` collection

## Firebase Collections

- **Input**: `editor_anycollectionname` - Integration data (GitHub, Jira, Slack, etc.)
- **Output**: `generated_articles` - Generated articles with metadata
# node_article_automation
