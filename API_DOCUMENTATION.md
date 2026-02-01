# API Documentation

## Overview

The Wonder Backend API is a comprehensive article generation system that creates technical articles from integrated data sources (GitHub, Jira, Slack, Linear, Discord, Crisp, HelpScout, Missive, Featurebase). The API uses AI-powered research, analysis, and content generation to produce well-structured articles with optional screenshot capture.

**Base URL:** `http://localhost:3001` (or your deployed URL)

**Content-Type:** `application/json`

**Response Format:** JSON (except for SSE streaming endpoints)

---

## Table of Contents

1. [Authentication](#authentication)
2. [Endpoints](#endpoints)
   - [Article Generation](#article-generation)
   - [Article Retrieval](#article-retrieval)
   - [Health Check](#health-check)
   - [Test Endpoints](#test-endpoints)
3. [Data Models](#data-models)
4. [Error Handling](#error-handling)
5. [Server-Sent Events (SSE)](#server-sent-events-sse)
6. [Integration Sources](#integration-sources)
7. [Examples](#examples)

---

## Authentication

Currently, the API does not require authentication. All endpoints are publicly accessible. In production, you should add authentication middleware.

---

## Endpoints

### Article Generation

#### `POST /generate-article`

Generates an article from integration data using a multi-phase pipeline. Returns real-time progress via Server-Sent Events (SSE).

**Request Body:**

```json
{
  "prompt": "How to register a company",           // Required: Either 'prompt' or 'userMessage'
  "userMessage": "How to register a company",     // Optional: Alternative to 'prompt'
  "integrations": "all",                           // Optional: "all" | "github" | ["github", "jira"] | single string
  "documentIds": ["doc1", "doc2"],                // Optional: Array of specific document IDs
  "generateScreenshot": false,                    // Optional: Enable screenshot generation
  "articleType": "helpdesk",                      // Optional: "helpdesk" | "blog" (default: "helpdesk")
  "websiteUrl": "https://example.com"             // Optional: Required if generateScreenshot=true
}
```

**Response Format:** Server-Sent Events (SSE) stream

**Event Types:**

1. **`init`** - Initialization event
   ```json
   {
     "step": "init",
     "status": "started",
     "requestId": "req_1234567890_abc123",
     "timestamp": "2026-02-02T10:00:00.000Z",
     "elapsedMs": 0,
     "message": "Article generation started",
     "input": {
       "prompt": "How to register a company",
       "integrations": "all",
       "documentIds": [],
       "generateScreenshot": false,
       "articleType": "helpdesk",
       "websiteUrl": null
     }
   }
   ```

2. **`fetch_data`** - Data fetching phase
   ```json
   {
     "step": "fetch_data",
     "status": "complete",
     "result": {
       "success": true,
       "timing": {
         "startedAt": "2026-02-02T10:00:00.000Z",
         "completedAt": "2026-02-02T10:00:05.000Z",
         "durationMs": 5000
       },
       "summary": {
         "totalSources": 3,
         "totalDocuments": 45,
         "sourcesSearched": ["github", "jira", "slack"],
         "sourcesFound": ["github", "jira"]
       },
       "sources": {
         "github": {
           "searched": true,
           "found": true,
           "count": 25,
           "metadata": {
             "fetchTimeMs": 3000,
             "collections": ["codebase_index_jobs", "code_chunks", "code_files"]
           }
         }
       }
     }
   }
   ```

3. **`research`** - Research and analysis phase

   **`research.plan`** - Research plan event (sent early, before analysis)
   ```json
   {
     "step": "research",
     "status": "plan",
     "plan": {
       "kind": "helpdesk",
       "enabledSources": ["github", "jira", "slack", "codebase_search", "web_search"],
       "tasks": [
         {
           "id": "thinking",
           "label": "Plan research strategy",
           "source": null
         },
         {
           "id": "github",
           "label": "Analyze codebase and repositories",
           "source": "github"
         },
         {
           "id": "jira",
           "label": "Review Jira issues and tickets",
           "source": "jira"
         },
         {
           "id": "synthesis",
           "label": "Summarize research findings",
           "source": null
         }
       ],
       "classification": {
         "userMessage": "How to register a company",
         "articleType": "helpdesk",
         "classifiedKind": "helpdesk",
         "classificationTimeMs": 500
       }
     },
     "message": "Research plan: helpdesk query with 5 enabled sources"
   }
   ```

   **`research.complete`** - Research completion event
   ```json
   {
     "step": "research",
     "status": "complete",
     "result": {
       "success": true,
       "timing": {
         "durationMs": 15000
       },
       "plan": {
         "kind": "helpdesk",
         "enabledSources": ["github", "jira", "slack", "codebase_search", "web_search"],
         "tasks": [...]
       },
       "analyses": {
         "github": {
           "analyzed": true,
           "stats": {
             "totalRepositories": 2,
             "totalFiles": 150,
             "totalChunks": 500
           }
         },
         "jira": {
           "analyzed": true,
           "stats": {
             "totalIssues": 20
           }
         }
       },
       "synthesis": {
         "model": "gpt-4o-mini",
         "tokensUsed": {
           "prompt": 2000,
           "completion": 1500,
           "total": 3500
         }
       },
       "findings": "Comprehensive research summary...",
       "confidence": "HIGH",
       "confidenceFactors": [
         {
           "factor": "Data volume",
           "score": 3,
           "reason": "45 documents found"
         }
       ]
     }
   }
   ```

4. **`screenshots`** - Screenshot generation phase (if enabled)
   ```json
   {
     "step": "screenshots",
     "status": "complete",
     "result": {
       "success": true,
       "timing": {
         "durationMs": 45000
       },
       "planning": {
         "plans": [
           {
             "stepNumber": 1,
             "description": "Navigate to registration page",
             "action": "Show homepage",
             "context": "Homepage with sign-up button"
           }
         ]
       },
       "automation": {
         "success": true,
         "browser": {
           "sessionViewerUrl": "https://steel.browser.com/session/123"
         },
         "screenshots": {
           "total": 5,
           "annotated": 5
         }
       },
       "screenshots": [
         {
           "step": 1,
           "url": "https://storage.googleapis.com/bucket/screenshot_1.jpg",
           "label": "Homepage view",
           "altText": "Screenshot showing homepage with registration button",
           "status": "uploaded"
         }
       ]
     }
   }
   ```

5. **`article`** - Article generation phase
   ```json
   {
     "step": "article",
     "status": "complete",
     "result": {
       "success": true,
       "timing": {
         "durationMs": 20000
       },
       "generation": {
         "model": "claude-sonnet-4-20250514",
         "tokensUsed": {
           "input": 5000,
           "output": 3000
         }
       },
       "article": {
         "length": 5000,
         "wordCount": 800,
         "hasScreenshotsEmbedded": true,
         "embeddedScreenshotCount": 3
       }
     }
   }
   ```

6. **`save`** - Save to Firebase phase
   ```json
   {
     "step": "save",
     "status": "complete",
     "result": {
       "success": true,
       "articleId": "article_1234567890_abc123",
       "collection": "generated_articles"
     }
   }
   ```

7. **`final`** - Final completion event
   ```json
   {
     "step": "final",
     "status": "complete",
     "success": true,
     "requestId": "req_1234567890_abc123",
     "totalDurationMs": 85000,
     "articleId": "article_1234567890_abc123",
     "article": "# Generated Article\n\nFull markdown content...",
     "summary": {
       "title": "How to register a company",
       "articleType": "helpdesk",
       "integrations": ["github", "jira"]
     },
     "pipeline": {
       "fetchData": {
         "durationMs": 5000,
         "sourcesFound": 2,
         "documentsFound": 45
       },
       "research": {
         "durationMs": 15000,
         "confidence": "HIGH"
       },
       "screenshots": {
         "durationMs": 45000,
         "captured": 5
       },
       "article": {
         "durationMs": 20000,
         "length": 5000,
         "wordCount": 800
       }
     }
   }
   ```

8. **`error`** - Error event
   ```json
   {
     "step": "error",
     "status": "error",
     "error": "Error message here",
     "stack": "Error stack trace (development only)"
   }
   ```

**cURL Example:**

```bash
curl -N -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "How to register a company",
    "integrations": "github",
    "documentIds": ["github_org_repo_1234567890"],
    "articleType": "helpdesk",
    "generateScreenshot": true,
    "websiteUrl": "https://www.example.com"
  }'
```

**JavaScript Example:**

```javascript
const eventSource = new EventSource('http://localhost:3001/generate-article', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    prompt: 'How to register a company',
    integrations: 'github',
    articleType: 'helpdesk'
  })
});

eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log(`Step: ${data.step}, Status: ${data.status}`);
  
  if (data.step === 'final') {
    console.log('Article generated:', data.article);
    eventSource.close();
  }
};
```

---

### Article Retrieval

#### `GET /articles`

Retrieves a list of all generated articles (metadata only, not full content).

**Query Parameters:** None

**Response:**

```json
{
  "success": true,
  "count": 10,
  "articles": [
    {
      "id": "article_1234567890_abc123",
      "title": "How to register a company",
      "articleType": "helpdesk",
      "integrations": ["github", "jira"],
      "createdAt": "2026-02-02T10:00:00.000Z",
      "updatedAt": "2026-02-02T10:00:00.000Z",
      "contentPreview": "This article explains how to register...",
      "contentLength": 5000,
      "researchConfidence": "HIGH",
      "screenshotsGenerated": true,
      "screenshotCount": 5
    }
  ],
  "timing": {
    "durationMs": 150
  }
}
```

**cURL Example:**

```bash
curl http://localhost:3001/articles
```

---

#### `GET /articles/:id`

Retrieves a specific article by ID with full content and metadata.

**Path Parameters:**
- `id` (string, required) - Article ID

**Response:**

```json
{
  "success": true,
  "found": true,
  "article": {
    "id": "article_1234567890_abc123",
    "title": "How to register a company",
    "content": "# Full Article Content\n\nComplete markdown article...",
    "articleType": "helpdesk",
    "integrations": ["github", "jira"],
    "documentIds": ["doc1", "doc2"],
    "prompt": "How to register a company",
    "researchData": {
      "confidence": "HIGH",
      "gaps": [],
      "findings": "Research summary...",
      "timing": {
        "durationMs": 15000
      }
    },
    "screenshots": [
      {
        "step": 1,
        "url": "https://storage.googleapis.com/bucket/screenshot_1.jpg",
        "label": "Homepage view",
        "altText": "Screenshot showing homepage",
        "status": "uploaded"
      }
    ],
    "generationDetails": {
      "articleTiming": {
        "durationMs": 20000
      },
      "tokensUsed": {
        "input": 5000,
        "output": 3000
      }
    },
    "createdAt": "2026-02-02T10:00:00.000Z",
    "updatedAt": "2026-02-02T10:00:00.000Z"
  },
  "timing": {
    "durationMs": 50
  }
}
```

**Error Response (404):**

```json
{
  "success": false,
  "found": false,
  "error": "Article not found"
}
```

**cURL Example:**

```bash
curl http://localhost:3001/articles/article_1234567890_abc123
```

---

### Health Check

#### `GET /health`

Health check endpoint to verify API status and Firebase connection.

**Response:**

```json
{
  "status": "ok",
  "timestamp": "2026-02-02T10:00:00.000Z",
  "firebase": "connected",
  "environment": "development"
}
```

**cURL Example:**

```bash
curl http://localhost:3001/health
```

---

### Test Endpoints

The API provides test endpoints for individual phase testing. These are useful for debugging and understanding each phase independently.

#### `GET /test`

Returns documentation for all test endpoints.

**Response:**

```json
{
  "message": "Article Generation Phase Testing Endpoints",
  "endpoints": {
    "POST /test/fetch-data": {
      "description": "Test Phase 1: Fetch Integration Data",
      "body": {
        "integrations": "string or array",
        "documentIds": "array of document IDs (optional)"
      }
    }
    // ... more endpoints
  }
}
```

---

#### `POST /test/fetch-data`

Test the data fetching phase independently.

**Request Body:**

```json
{
  "integrations": "github",
  "documentIds": ["doc1", "doc2"]
}
```

**Response:**

```json
{
  "success": true,
  "phase": "fetch_data",
  "result": {
    "success": true,
    "timing": {
      "durationMs": 5000
    },
    "summary": {
      "totalSources": 1,
      "totalDocuments": 25
    },
    "sources": {
      "github": {
        "searched": true,
        "found": true,
        "count": 25
      }
    },
    "rawDataCount": 25,
    "sampleData": [
      {
        "id": "doc1",
        "source": "github",
        "type": "codebase_job",
        "preview": "{...}"
      }
    ]
  }
}
```

---

#### `POST /test/research`

Test the research phase independently.

**Request Body:**

```json
{
  "userMessage": "How to register a company",
  "articleType": "helpdesk",
  "integrations": "github",
  "documentIds": ["doc1"]
}
```

**Response:**

```json
{
  "success": true,
  "phase": "research",
  "result": {
    "success": true,
    "timing": {
      "durationMs": 15000
    },
    "analyses": {
      "github": {
        "analyzed": true,
        "stats": {
          "totalRepositories": 1,
          "totalFiles": 50,
          "totalChunks": 200
        }
      }
    },
    "synthesis": {
      "model": "gpt-4o-mini",
      "tokensUsed": {
        "total": 3500
      }
    },
    "findings": "Research summary...",
    "confidence": "HIGH"
  }
}
```

---

#### `POST /test/screenshots`

Test the screenshot generation phase independently.

**Request Body:**

```json
{
  "websiteUrl": "https://www.example.com",
  "userMessage": "How to register a company",
  "articleTitle": "Registration Guide"
}
```

**Response:**

```json
{
  "success": true,
  "phase": "screenshots",
  "result": {
    "success": true,
    "timing": {
      "durationMs": 45000
    },
    "planning": {
      "plans": [
        {
          "stepNumber": 1,
          "description": "Navigate to registration page",
          "action": "Show homepage",
          "context": "Homepage with sign-up button"
        }
      ]
    },
    "screenshots": [
      {
        "step": 1,
        "url": "https://storage.googleapis.com/bucket/screenshot_1.jpg",
        "label": "Homepage view",
        "altText": "Screenshot showing homepage",
        "status": "uploaded"
      }
    ]
  }
}
```

---

#### `POST /test/article`

Test the article generation phase independently.

**Request Body:**

```json
{
  "userMessage": "How to register a company",
  "articleType": "helpdesk",
  "researchData": {
    "findings": "Research summary...",
    "analyses": {}
  },
  "screenshots": [
    {
      "step": 1,
      "url": "https://storage.googleapis.com/bucket/screenshot_1.jpg",
      "label": "Homepage view"
    }
  ]
}
```

**Response:**

```json
{
  "success": true,
  "phase": "article",
  "result": {
    "success": true,
    "timing": {
      "durationMs": 20000
    },
    "generation": {
      "model": "claude-sonnet-4-20250514",
      "tokensUsed": {
        "input": 5000,
        "output": 3000
      }
    },
    "article": {
      "content": "# Generated Article\n\nFull content...",
      "length": 5000,
      "wordCount": 800,
      "hasScreenshotsEmbedded": true,
      "embeddedScreenshotCount": 3
    }
  }
}
```

---

#### `POST /test/search`

Test the search service (web search, codebase search, SEO analysis).

**Request Body:**

```json
{
  "type": "web",              // Optional: "web" | "codebase" | "seo" | omit for all
  "query": "registration",     // For codebase search
  "urls": ["https://example.com"],  // For web search
  "orgId": "github_org_repo",  // For codebase search
  "userWants": "How to register"  // For SEO analysis
}
```

**Response:**

```json
{
  "success": true,
  "phase": "search",
  "result": {
    "webSearch": {
      "success": true,
      "results": [
        {
          "title": "Registration Guide",
          "url": "https://example.com/register",
          "snippet": "Content snippet...",
          "relevance": 0.85
        }
      ],
      "summary": {
        "urlsSuccessful": 5,
        "urlsFailed": 0
      }
    },
    "codebaseSearch": {
      "success": true,
      "results": {
        "chunks": [
          {
            "path": "src/auth/register.js",
            "name": "registerUser",
            "similarity": 0.92
          }
        ]
      }
    },
    "seoKeywords": {
      "success": true,
      "primaryKeywords": ["registration", "sign up"],
      "longTailKeywords": ["how to register company", "company registration process"]
    }
  }
}
```

---

## Data Models

### Integration Data Structure

#### GitHub (Codebase Job)

```json
{
  "id": "github_org_repo_1234567890",
  "source": "github",
  "type": "codebase_job",
  "orgId": "github_org_repo",
  "repository": {
    "owner": "org",
    "repo": "repo",
    "branch": "main",
    "url": "https://github.com/org/repo"
  },
  "stats": {
    "totalFiles": 100,
    "indexedFiles": 50,
    "indexedChunks": 200,
    "currentIndex": 50
  },
  "codeChunks": [
    {
      "id": "chunk_123",
      "path": "src/auth/register.js",
      "name": "registerUser",
      "type": "function",
      "code": "function registerUser() {...}",
      "signature": "registerUser(email: string, password: string): Promise<User>",
      "language": "typescript"
    }
  ],
  "codeFiles": [
    {
      "id": "file_123",
      "path": "src/auth/register.js",
      "content": "Full file content...",
      "language": "typescript",
      "size": 5000
    }
  ]
}
```

#### Jira Issue

```json
{
  "id": "site1_PROJ_ISSUE-1",
  "source": "jira",
  "type": "issue",
  "key": "PROJ-1",
  "summary": "Implement user registration",
  "description": "Full issue description...",
  "status": "In Progress",
  "priority": "High",
  "assignee": "user@example.com",
  "labels": ["feature", "auth"],
  "created": "2026-01-01T00:00:00.000Z",
  "updated": "2026-01-15T00:00:00.000Z"
}
```

#### Slack Message

```json
{
  "id": "slack_msg_123",
  "source": "slack",
  "type": "message",
  "text": "Message content...",
  "userId": "U123456",
  "channel": "general",
  "timestamp": "1234567890.123456",
  "threadTs": null,
  "reactions": []
}
```

#### Linear Issue

```json
{
  "id": "linear_issue_123",
  "source": "linear",
  "type": "issue",
  "identifier": "PROJ-1",
  "title": "Implement user registration",
  "description": "Full issue description...",
  "state": "In Progress",
  "priority": "High",
  "assignee": "user@example.com",
  "team": "Engineering",
  "labels": ["feature"]
}
```

### Article Structure

```json
{
  "id": "article_1234567890_abc123",
  "title": "How to register a company",
  "content": "# Article Title\n\nFull markdown content with embedded screenshots:\n\n![Alt text](https://storage.googleapis.com/bucket/screenshot.jpg)\n\n...",
  "articleType": "helpdesk",
  "integrations": ["github", "jira"],
  "documentIds": ["doc1", "doc2"],
  "prompt": "How to register a company",
  "researchData": {
    "confidence": "HIGH",
    "gaps": [],
    "findings": "Research summary...",
    "timing": {
      "durationMs": 15000
    }
  },
  "screenshots": [
    {
      "step": 1,
      "url": "https://storage.googleapis.com/bucket/screenshot_1.jpg",
      "label": "Homepage view",
      "altText": "Screenshot showing homepage",
      "context": "Homepage with sign-up button",
      "pageUrl": "https://example.com",
      "coordinates": {
        "x": 100,
        "y": 200
      },
      "status": "uploaded",
      "timestamp": 1234567890,
      "uploadedAt": "2026-02-02T10:00:00.000Z"
    }
  ],
  "generationDetails": {
    "articleTiming": {
      "durationMs": 20000
    },
    "tokensUsed": {
      "input": 5000,
      "output": 3000
    }
  },
  "createdAt": "2026-02-02T10:00:00.000Z",
  "updatedAt": "2026-02-02T10:00:00.000Z"
}
```

---

## Error Handling

All endpoints return consistent error responses:

**Error Response Format:**

```json
{
  "success": false,
  "error": "Error message here",
  "requestId": "req_1234567890_abc123"  // For /generate-article endpoint
}
```

**HTTP Status Codes:**

- `200` - Success
- `400` - Bad Request (invalid parameters)
- `404` - Not Found (article not found)
- `500` - Internal Server Error

**Common Error Scenarios:**

1. **Missing Required Field:**
   ```json
   {
     "success": false,
     "error": "Either \"prompt\" or \"userMessage\" is required to generate an article"
   }
   ```

2. **No Data Found:**
   ```json
   {
     "success": false,
     "error": "No data found for the specified integrations and document IDs"
   }
   ```

3. **Article Not Found:**
   ```json
   {
     "success": false,
     "found": false,
     "error": "Article not found"
   }
   ```

4. **Firebase Error:**
   ```json
   {
     "success": false,
     "error": "Failed to save article: Firebase error message"
   }
   ```

---

## Server-Sent Events (SSE)

The `/generate-article` endpoint uses Server-Sent Events (SSE) to stream real-time progress updates. Each event follows this format:

```
data: {"step": "fetch_data", "status": "complete", ...}\n\n
```

**Event Structure:**

- `step` - Current pipeline step (`init`, `fetch_data`, `research`, `screenshots`, `article`, `save`, `final`, `error`)
- `status` - Step status (`started`, `starting`, `in_progress`, `complete`, `error`)
- `requestId` - Unique request identifier
- `timestamp` - ISO timestamp
- `elapsedMs` - Milliseconds elapsed since request start
- `result` - Step-specific result data (for `complete` status)
- `error` - Error message (for `error` status)

**Progress Sub-Steps:**

Some steps emit progress events with `subStep` field:

- `research` → `github`, `jira`, `slack`, `linear`, `web_search`, `codebase_search`, `seo`, `synthesis`
- `screenshots` → `planning`, `prompt`, `automation`, `upload`

---

## Integration Sources

The API supports the following integration sources:

| Source | Description | Data Type | Collections Used |
|--------|-------------|-----------|------------------|
| `github` | GitHub repositories and codebase | Codebase jobs, code chunks, code files | `codebase_index_jobs`, `code_chunks`, `code_files`, `editor_anycollectionname` |
| `jira` | Jira issues and tickets | Issues | `editor_anycollectionname` |
| `slack` | Slack messages and conversations | Messages | `editor_anycollectionname` |
| `linear` | Linear issues | Issues | `editor_anycollectionname` |
| `discord` | Discord messages | Messages | `editor_anycollectionname` |
| `crisp` | Crisp chat conversations | Conversations | `editor_anycollectionname` |
| `helpscout` | HelpScout conversations | Conversations | `editor_anycollectionname` |
| `missive` | Missive conversations | Conversations | `editor_anycollectionname` |
| `featurebase` | Featurebase feedback | Feedback items | `editor_anycollectionname` |

**Special Handling for GitHub:**

When `documentIds` contains GitHub codebase job IDs (format: `github_org_repo_timestamp`), the API:
1. Fetches job metadata from `codebase_index_jobs`
2. Retrieves associated code chunks from `code_chunks`
3. Retrieves associated code files from `code_files`
4. Provides semantic codebase search capabilities

---

## Examples

### Example 1: Generate Article from GitHub Codebase

```bash
curl -N -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "How to implement user authentication",
    "integrations": "github",
    "documentIds": ["github_org_repo_1234567890"],
    "articleType": "helpdesk"
  }'
```

### Example 2: Generate Article with Screenshots

```bash
curl -N -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "How to register a company on our platform",
    "integrations": "all",
    "articleType": "helpdesk",
    "generateScreenshot": true,
    "websiteUrl": "https://www.example.com"
  }'
```

### Example 3: Generate Article from Multiple Sources

```bash
curl -N -X POST http://localhost:3001/generate-article \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "Latest features and improvements",
    "integrations": ["github", "jira", "slack"],
    "articleType": "blog"
  }'
```

### Example 4: Retrieve All Articles

```bash
curl http://localhost:3001/articles
```

### Example 5: Retrieve Specific Article

```bash
curl http://localhost:3001/articles/article_1234567890_abc123
```

### Example 6: Test Individual Phase

```bash
curl -X POST http://localhost:3001/test/research \
  -H "Content-Type: application/json" \
  -d '{
    "userMessage": "How to register a company",
    "articleType": "helpdesk",
    "integrations": "github"
  }'
```

---

## Query Classification & Research Planning

The API uses intelligent query classification to determine which research sources to enable. This ensures efficient research by only analyzing relevant sources based on the query type.

### How It Works

1. **Query Classification**: When a query comes in, the system uses AI (GPT-4o-mini) to classify the query into one of these content kinds:
   - `blog` - Blog articles, thought leadership, industry trends
   - `helpdesk` - Help documentation, how-to guides, troubleshooting
   - `code_research` - Understanding codebase, finding code, technical implementation
   - `content_gap` - Finding missing content, identifying gaps
   - `database_search` - Searching through tickets, messages, structured data
   - `changelog` - Release notes, updates, what's new
   - `generic` - General purpose or unclear intent

2. **Source Enablement**: Based on the classified kind, specific research sources are enabled:
   
   | Content Kind | Enabled Sources |
   |-------------|----------------|
   | `blog` | web_search, seo, github, codebase_search, linear |
   | `helpdesk` | jira, linear, slack, crisp, helpscout, missive, featurebase, github, codebase_search, web_search |
   | `code_research` | github, codebase_search, linear |
   | `content_gap` | jira, linear, slack, crisp, helpscout, missive, featurebase |
   | `database_search` | All integration sources + codebase_search |
   | `changelog` | github, codebase_search, linear, jira |
   | `generic` | github, jira, linear, slack, codebase_search, web_search |

3. **Dynamic Task List**: The system generates a task list showing only the steps for enabled sources. This is sent early in the research phase via the `research.plan` event.

### Benefits

- **Efficiency**: Only relevant sources are analyzed, reducing latency and API costs
- **Transparency**: The research plan is visible to users, showing what will be researched
- **Flexibility**: Different query types get optimized research strategies
- **Intelligence**: AI classification adapts to user intent, not just article type

---

## Architecture Overview

The article generation pipeline consists of 5 main phases:

1. **Data Fetching** (`fetch_data`)
   - Fetches data from Firebase collections based on integration sources
   - Supports filtering by document IDs
   - Returns structured data with source breakdown

2. **Research** (`research`)
   - **Query Classification**: Uses AI to classify query and determine enabled sources
   - **Research Planning**: Builds task list based on enabled sources
   - Analyzes data from enabled integration sources only
   - Performs web search (if enabled and URLs detected)
   - Performs semantic codebase search (if enabled and GitHub data available)
   - Analyzes SEO keywords (if enabled)
   - Synthesizes findings using AI (GPT-4o-mini)

3. **Screenshot Generation** (`screenshots`) - Optional
   - Plans screenshots based on research findings
   - Generates browser automation prompt using Claude
   - Executes browser automation using Steel Browser + Claude Agent
   - Captures and uploads screenshots to Firebase Storage
   - Generates alt text using GPT-4 Vision

4. **Article Generation** (`article`)
   - Generates article using Claude Sonnet 4
   - Embeds screenshots inline within article content
   - Uses research findings and integration data as context

5. **Save** (`save`)
   - Saves article to Firebase `generated_articles` collection
   - Stores metadata, research data, and screenshot references

**AI Models Used:**

- **OpenAI GPT-4o-mini** - Research synthesis, screenshot planning, alt text generation, SEO analysis
- **OpenAI GPT-4o** - Alt text generation from screenshots
- **OpenAI text-embedding-3-small** - Codebase semantic search embeddings
- **Anthropic Claude Sonnet 4** - Article generation, browser automation prompt generation, browser automation agent

**External Services:**

- **Firebase Firestore** - Data storage
- **Firebase Storage** - Screenshot storage
- **Steel Browser** - Browser automation for screenshots
- **Jina AI** - Web content extraction (for web search)

---

## Environment Variables

Required environment variables:

```env
# Firebase Configuration
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
# OR use individual vars:
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_CLIENT_EMAIL=your-service-account@project.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-bucket.appspot.com

# AI Services
OPENAI_API_KEY=your_openai_api_key
ANTHROPIC_API_KEY=your_anthropic_api_key

# Browser Automation (optional, for screenshots)
STEEL_API_KEY=your_steel_api_key
CAPSOLVER_API_KEY=your_capsolver_api_key  # Optional, for CAPTCHA solving

# Server
PORT=3001
NODE_ENV=development
```

---

## Rate Limits

Currently, there are no rate limits implemented. In production, you should add rate limiting middleware.

---

## Support

For issues or questions, please refer to the project repository or contact the development team.

---

**Last Updated:** February 2, 2026
