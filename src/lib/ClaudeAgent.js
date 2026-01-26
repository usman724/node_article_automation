/**
 * Claude Agent - Uses Anthropic's Computer Use capability to control the browser
 */
const Anthropic = require('@anthropic-ai/sdk');

class ClaudeAgent {
  constructor(apiKey, browser, model = 'claude-sonnet-4-20250514') {
    this.client = new Anthropic({
      apiKey,
      timeout: 120000,
      maxRetries: 2,
      defaultHeaders: {
        'anthropic-beta': 'computer-use-2025-01-24',
      },
    });
    this.computer = browser;
    this.model = model;
  }

  /**
   * Execute a browser action based on tool input
   */
  async executeAction(tool) {
    const input = tool.input;
    const actionType = input.action || input.type;

    switch (actionType) {
      case 'mouse_move':
        await this.computer.click(input.coordinate[0], input.coordinate[1]);
        break;
      case 'left_click':
        await this.computer.click(input.coordinate[0], input.coordinate[1], 'left');
        break;
      case 'right_click':
        await this.computer.click(input.coordinate[0], input.coordinate[1], 'right');
        break;
      case 'type':
        await this.computer.type(input.text || '');
        break;
      case 'goto':
        await this.computer.goto(input.url || '');
        break;
      case 'key':
        const key = input.text;
        const page = this.computer.getPage();
        if (key === 'Return' || key === 'Enter') {
          await page?.keyboard.press('Enter');
        } else if (key === 'Escape') {
          await page?.keyboard.press('Escape');
        } else if (key && key.includes('ctrl+')) {
          const letter = key.replace('ctrl+', '');
          await page?.keyboard.press(`Control+${letter}`);
        } else if (key) {
          await page?.keyboard.press(key);
        }
        break;
      case 'screenshot':
        // No action needed, screenshot is taken after
        break;
      default:
        console.log(`[ClaudeAgent] Unknown action type: ${actionType}`);
    }
  }

  /**
   * Execute a task using Claude Computer Use
   */
  async executeTask(task, maxIterations = 25) {
    const [width, height] = this.computer.dimensions;

    console.log(`[ClaudeAgent] Executing task: ${task}`);
    console.log('='.repeat(60));

    const messages = [
      {
        role: 'user',
        content: task,
      },
    ];

    let iterations = 0;
    const MAX_CONTEXT_MESSAGES = 10;
    const MAX_RETRIES = 3;

    while (iterations < maxIterations) {
      iterations++;

      let retryCount = 0;
      let lastError = null;

      while (retryCount <= MAX_RETRIES) {
        try {
          const screenshotBase64 = await this.computer.screenshot('screenshot');

          const screenshotMessage = {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/jpeg',
                  data: screenshotBase64,
                },
              },
            ],
          };

          messages.push(screenshotMessage);

          const response = await this.client.messages.create({
            model: this.model,
            max_tokens: 4096,
            messages,
            system: `You are a fully autonomous browser automation agent. Your ONLY job is to complete the given task by interacting with the browser.

IMPORTANT: The browser is ALREADY on the target website. You should see the webpage in the screenshot. If you see the website, start clicking buttons and interacting with the page directly - DO NOT try to navigate to any URL.

CRITICAL RULES:
1. NEVER ask questions or request user input - you must work completely autonomously
2. NEVER wait for user confirmation - take all necessary actions immediately
3. Use the computer tool to click buttons, links, and interact with the page
4. The page is ALREADY loaded - look at the screenshot and click on visible buttons/links to navigate
5. DO NOT try to type URLs in the address bar - use the website's navigation buttons instead
6. When you see pre-filled form fields, you can clear them by clicking and selecting all (if needed) before typing new values
7. After completing all steps of the task, respond with "TASK_COMPLETED:" followed by a brief summary
8. If you encounter any obstacles, try alternative approaches - do NOT ask for help
9. Take screenshots to observe the current state, then take appropriate actions
10. Be efficient - don't overthink, just execute the task step by step
11. IMPORTANT: Do NOT open new tabs or windows (avoid ctrl+t, ctrl+n) - stay in the current tab
12. Focus on clicking buttons like "Get Started", "Sign Up", "Register", "Login" etc. visible on the page

You have full autonomy. Complete the task without ANY user interaction.`,
            tools: [
              {
                type: 'computer_20250124',
                name: 'computer',
                display_width_px: width,
                display_height_px: height,
              },
            ],
          });

          console.log(`[ClaudeAgent] Iteration ${iterations}: ${response.stop_reason}`);

          messages.push({
            role: 'assistant',
            content: response.content,
          });

          // Prune context if too long
          if (messages.length > MAX_CONTEXT_MESSAGES + 1) {
            const initialTask = messages[0];
            const recentMessages = messages.slice(-(MAX_CONTEXT_MESSAGES));
            messages.length = 0;
            messages.push(initialTask, ...recentMessages);
            console.log(`[ClaudeAgent] Pruned context to ${messages.length} messages`);
          }

          // Check if task is complete
          if (response.stop_reason === 'end_turn') {
            const textContent = response.content.find((c) => c.type === 'text');
            if (textContent && 'text' in textContent) {
              return `TASK_COMPLETED: ${textContent.text}`;
            }
            return 'TASK_COMPLETED: Task finished successfully';
          }

          // Process tool uses
          const toolUses = response.content.filter((c) => c.type === 'tool_use');

          if (toolUses.length === 0) {
            break;
          }

          const toolResults = [];

          for (const toolUse of toolUses) {
            if (toolUse.type !== 'tool_use') continue;

            const input = toolUse.input;
            const actionType = input.action || input.type;

            console.log(`[ClaudeAgent] Action: ${actionType}(${JSON.stringify(input)})`);

            try {
              await this.executeAction(toolUse);

              // Wait for page to update after action
              const page = this.computer.getPage();
              if (page) {
                if (actionType === 'goto') {
                  try {
                    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
                  } catch {}
                  await new Promise(resolve => setTimeout(resolve, 1000));
                } else if (['left_click', 'right_click', 'mouse_move'].includes(actionType)) {
                  await new Promise(resolve => setTimeout(resolve, 1000));
                } else if (actionType === 'type') {
                  await new Promise(resolve => setTimeout(resolve, 500));
                } else {
                  await new Promise(resolve => setTimeout(resolve, 500));
                }
              }

              let coordinates;
              let description = `${actionType}`;

              if (['mouse_move', 'left_click', 'right_click'].includes(actionType)) {
                coordinates = { x: input.coordinate[0], y: input.coordinate[1] };
                description = `${actionType} at (${coordinates.x}, ${coordinates.y})`;
              } else if (actionType === 'type') {
                description = `Type: "${input.text}"`;
              } else if (actionType === 'key') {
                description = `Press key: ${input.text}`;
              } else if (actionType === 'goto') {
                description = `Navigate to: ${input.url}`;
              }

              // Take screenshot
              const currentUrl = this.computer.getCurrentUrl();
              const isValidPage = currentUrl &&
                                 currentUrl !== 'about:blank' &&
                                 currentUrl !== '' &&
                                 !currentUrl.startsWith('chrome-extension://');

              if (!isValidPage && actionType !== 'goto') {
                console.log(`[ClaudeAgent] Page may not be ready: ${currentUrl}, waiting...`);
                await new Promise(resolve => setTimeout(resolve, 1000));
              }

              const newScreenshot = await this.computer.screenshot(
                `${actionType}(${JSON.stringify(input)})`,
                coordinates,
                actionType,
                description
              );

              toolResults.push({
                type: 'tool_result',
                tool_use_id: toolUse.id,
                content: [
                  {
                    type: 'image',
                    source: {
                      type: 'base64',
                      media_type: 'image/jpeg',
                      data: newScreenshot,
                    },
                  },
                ],
              });
            } catch (error) {
              toolResults.push({
                type: 'tool_result',
                tool_use_id: toolUse.id,
                content: `Error: ${error.message}`,
                is_error: true,
              });
            }
          }

          messages.push({
            role: 'user',
            content: toolResults,
          });

          break;

        } catch (error) {
          lastError = error;
          retryCount++;

          const errorMessage = error.message || String(error);
          const statusCode = error.status || error.statusCode;

          const isRetryable =
            errorMessage.includes('Connection') ||
            errorMessage.includes('timeout') ||
            errorMessage.includes('ECONNRESET') ||
            errorMessage.includes('ETIMEDOUT') ||
            statusCode === 500 ||
            statusCode === 502 ||
            statusCode === 503 ||
            statusCode === 504 ||
            statusCode === 529;

          if (isRetryable && retryCount <= MAX_RETRIES) {
            const waitTime = Math.pow(2, retryCount) * 1000;
            console.error(`[ClaudeAgent] Transient error (attempt ${retryCount}/${MAX_RETRIES}): ${errorMessage}`);
            console.log(`[ClaudeAgent] Waiting ${waitTime / 1000}s before retry...`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
            continue;
          } else {
            throw error;
          }
        }
      }

      if (retryCount > MAX_RETRIES && lastError) {
        throw lastError;
      }
    }

    return 'Task execution completed (max iterations reached)';
  }
}

module.exports = { ClaudeAgent };
