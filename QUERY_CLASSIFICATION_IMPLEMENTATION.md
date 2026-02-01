# Query Classification & Dynamic Research Source Selection

## Overview

The API now includes intelligent query classification that determines which research sources to enable based on the query type and article type. This ensures efficient research by only analyzing relevant sources.

## Implementation Summary

### New Files Created

1. **`src/utils/researchPlan.js`**
   - Query classification using AI (GPT-4o-mini)
   - Source enablement mapping based on content kind
   - Dynamic task list generation
   - Research execution plan builder

### Files Modified

1. **`src/services/research.service.js`**
   - Integrated research plan building at the start of research phase
   - Added checks to only analyze enabled sources
   - Includes research plan in result structure

2. **`src/routes/article.routes.js`**
   - Added `research.plan` event to send research plan early
   - Includes plan in research completion event

3. **`src/routes/test.routes.js`**
   - Includes plan in test research response

4. **`src/utils/index.js`**
   - Exports research plan utilities

5. **`API_DOCUMENTATION.md`**
   - Added section on Query Classification & Research Planning
   - Updated research event documentation
   - Updated architecture overview

## How It Works

### 1. Query Classification

When a research request comes in, the system:

1. Calls `buildResearchExecutionPlan(userMessage, articleType)`
2. Uses AI (GPT-4o-mini) to classify the query into a content kind:
   - `blog` - Blog articles, thought leadership
   - `helpdesk` - Help documentation, how-to guides
   - `code_research` - Code understanding, implementation details
   - `content_gap` - Finding missing content
   - `database_search` - Searching structured data
   - `changelog` - Release notes, updates
   - `generic` - General purpose

### 2. Source Enablement

Based on the classified kind, specific research sources are enabled:

| Content Kind | Enabled Sources |
|-------------|----------------|
| **blog** | web_search, seo, github, codebase_search, linear |
| **helpdesk** | jira, linear, slack, crisp, helpscout, missive, featurebase, github, codebase_search, web_search |
| **code_research** | github, codebase_search, linear |
| **content_gap** | jira, linear, slack, crisp, helpscout, missive, featurebase |
| **database_search** | All integration sources + codebase_search |
| **changelog** | github, codebase_search, linear, jira |
| **generic** | github, jira, linear, slack, codebase_search, web_search |

### 3. Dynamic Analysis

The research service only performs analyses for enabled sources:

```javascript
// Before: Analyzed all sources with data
if (dataBySource.github.length > 0) {
  // analyze github
}

// After: Only analyzes if enabled
if (enabledSources.has(ResearchSource.GITHUB) && dataBySource.github.length > 0) {
  // analyze github
}
```

### 4. Task List Generation

A dynamic task list is generated showing only steps for enabled sources:

```javascript
tasks = [
  { id: 'thinking', label: 'Plan research strategy' },
  { id: 'review_documentation', label: 'Check for similar existing content' },
  // Only tasks for enabled sources are added
  { id: 'github', label: 'Analyze codebase and repositories' }, // if github enabled
  { id: 'jira', label: 'Review Jira issues and tickets' }, // if jira enabled
  // ...
  { id: 'synthesis', label: 'Summarize research findings' }
]
```

## API Response Changes

### New Event: `research.plan`

Sent early in the research phase, before analysis begins:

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
      }
      // ... more tasks
    ],
    "classification": {
      "userMessage": "How to register a company",
      "articleType": "helpdesk",
      "classifiedKind": "helpdesk",
      "classificationTimeMs": 500
    }
  }
}
```

### Updated Event: `research.complete`

Now includes the plan:

```json
{
  "step": "research",
  "status": "complete",
  "result": {
    "plan": {
      "kind": "helpdesk",
      "enabledSources": ["github", "jira", "slack"],
      "tasks": [...]
    },
    "analyses": {
      // Only enabled sources will have analysis results
    }
  }
}
```

## Benefits

1. **Efficiency**: Only relevant sources are analyzed, reducing:
   - API call costs (fewer AI calls)
   - Latency (faster research phase)
   - Unnecessary processing

2. **Transparency**: Users can see:
   - What query type was detected
   - Which sources will be researched
   - The complete task list

3. **Intelligence**: The system adapts to:
   - User intent (not just article type)
   - Query content (code queries get code sources)
   - Context (blog queries get SEO, helpdesk gets tickets)

4. **Flexibility**: Easy to:
   - Add new content kinds
   - Modify source mappings
   - Adjust classification logic

## Example Scenarios

### Scenario 1: Blog Article Query

**Query:** "Write a blog about React hooks"

**Classification:** `blog`

**Enabled Sources:** web_search, seo, github, codebase_search, linear

**Tasks Shown:**
- Plan research strategy
- Check for similar existing content
- Search the web
- Analyze SEO keywords
- Analyze codebase and repositories
- Perform semantic codebase search
- Review Linear issues
- Summarize research findings

**Disabled Sources:** jira, slack, crisp, helpscout, missive, featurebase, discord

---

### Scenario 2: Helpdesk Query

**Query:** "Create a helpdesk guide for authentication"

**Classification:** `helpdesk`

**Enabled Sources:** jira, linear, slack, crisp, helpscout, missive, featurebase, github, codebase_search, web_search

**Tasks Shown:**
- Plan research strategy
- Check for similar existing content
- Analyze codebase and repositories
- Perform semantic codebase search
- Review Jira issues and tickets
- Review Linear issues
- Analyze Slack messages
- Review Crisp conversations
- Review HelpScout conversations
- Review Missive conversations
- Review Featurebase feedback
- Search the web
- Summarize research findings

**Disabled Sources:** seo, discord

---

### Scenario 3: Code Research Query

**Query:** "Tell me what code is responsible for custom domains"

**Classification:** `code_research`

**Enabled Sources:** github, codebase_search, linear

**Tasks Shown:**
- Plan research strategy
- Check for similar existing content
- Analyze codebase and repositories
- Perform semantic codebase search
- Review Linear issues
- Summarize research findings

**Disabled Sources:** jira, slack, web_search, seo, crisp, helpscout, missive, featurebase, discord

---

## Testing

Test the classification system:

```bash
# Test blog classification
curl -X POST http://localhost:3001/test/research \
  -H "Content-Type: application/json" \
  -d '{
    "userMessage": "Write a blog about React hooks",
    "articleType": "blog"
  }'

# Test helpdesk classification
curl -X POST http://localhost:3001/test/research \
  -H "Content-Type: application/json" \
  -d '{
    "userMessage": "Create a helpdesk guide for authentication",
    "articleType": "helpdesk"
  }'

# Test code research classification
curl -X POST http://localhost:3001/test/research \
  -H "Content-Type: application/json" \
  -d '{
    "userMessage": "Tell me what code is responsible for custom domains",
    "articleType": "helpdesk"
  }'
```

Check the `plan` field in the response to see:
- Classified kind
- Enabled sources
- Task list

## Future Enhancements

1. **User Override**: Allow users to manually enable/disable sources
2. **Learning**: Track which sources were most useful for each query type
3. **Custom Mappings**: Allow per-organization source mappings
4. **Confidence Scoring**: Show confidence in classification
5. **Multi-Kind Detection**: Support queries that span multiple content kinds

## Files Reference

- **Classification Logic**: `src/utils/researchPlan.js`
- **Research Service**: `src/services/research.service.js`
- **API Routes**: `src/routes/article.routes.js`
- **Documentation**: `API_DOCUMENTATION.md`

---

**Last Updated:** February 2, 2026
