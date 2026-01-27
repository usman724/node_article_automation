#!/bin/bash

# Test script for individual phase testing
# Usage: ./test-phases.sh [phase]
# Phases: fetch-data, research, screenshots, article, search

BASE_URL="http://localhost:3001"
PHASE=${1:-"all"}

echo "🧪 Testing Article Generation Phases"
echo "======================================"
echo ""

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Test Phase 1: Fetch Data
test_fetch_data() {
    echo -e "${BLUE}📥 Testing Phase 1: Fetch Data${NC}"
    echo "-----------------------------------"
    curl -X POST "${BASE_URL}/test/fetch-data" \
        -H "Content-Type: application/json" \
        -d '{
            "integrations": "github",
            "documentIds": ["github_muhammadmueenarif_topstartnow_1769347876377"]
        }' | python3 -m json.tool
    echo ""
    echo ""
}

# Test Phase 2: Research
test_research() {
    echo -e "${BLUE}🔍 Testing Phase 2: Research${NC}"
    echo "-----------------------------------"
    curl -X POST "${BASE_URL}/test/research" \
        -H "Content-Type: application/json" \
        -d '{
            "userMessage": "How to register a company",
            "articleType": "helpdesk",
            "integrations": "github",
            "documentIds": ["github_muhammadmueenarif_topstartnow_1769347876377"]
        }' | python3 -m json.tool
    echo ""
    echo ""
}

# Test Phase 3: Screenshots
test_screenshots() {
    echo -e "${BLUE}📸 Testing Phase 3: Screenshots${NC}"
    echo "-----------------------------------"
    curl -X POST "${BASE_URL}/test/screenshots" \
        -H "Content-Type: application/json" \
        -d '{
            "websiteUrl": "https://www.topstartnow.com",
            "userMessage": "How to register a company"
        }' | python3 -m json.tool
    echo ""
    echo ""
}

# Test Phase 4: Article Generation
test_article() {
    echo -e "${BLUE}📝 Testing Phase 4: Article Generation${NC}"
    echo "-----------------------------------"
    curl -X POST "${BASE_URL}/test/article" \
        -H "Content-Type: application/json" \
        -d '{
            "userMessage": "How to register a company",
            "articleType": "helpdesk"
        }' | python3 -m json.tool
    echo ""
    echo ""
}

# Test Search Service
test_search() {
    echo -e "${BLUE}🔎 Testing Search Service${NC}"
    echo "-----------------------------------"
    curl -X POST "${BASE_URL}/test/search" \
        -H "Content-Type: application/json" \
        -d '{
            "type": "web",
            "urls": ["https://www.topstartnow.com"],
            "query": "registration"
        }' | python3 -m json.tool
    echo ""
    echo ""
}

# Main
case $PHASE in
    "fetch-data")
        test_fetch_data
        ;;
    "research")
        test_research
        ;;
    "screenshots")
        test_screenshots
        ;;
    "article")
        test_article
        ;;
    "search")
        test_search
        ;;
    "all")
        echo -e "${YELLOW}Running all phase tests...${NC}"
        echo ""
        test_fetch_data
        test_research
        test_screenshots
        test_article
        test_search
        echo -e "${GREEN}✅ All tests completed!${NC}"
        ;;
    *)
        echo "Usage: $0 [phase]"
        echo "Phases: fetch-data, research, screenshots, article, search, all"
        exit 1
        ;;
esac
