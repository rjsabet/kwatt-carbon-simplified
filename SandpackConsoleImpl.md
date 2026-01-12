# Implementation Plan - Sandpack Console Error Integration

## Goal Description
Enable the AI model to access Sandpack console outputs (specifically errors) to improve its ability to auto-fix issues. This will be achieved by capturing console errors from the Sandpack preview and including them in the chat context sent to the AI.

## User Review Required
> [!NOTE]
> This change modifies how messages are constructed in `Editor.jsx` to potentially include a new "[Console Logs]" section.

## Proposed Changes

### [Frontend]
#### [MODIFY] [Editor.jsx](file:///Users/razan/Desktop/kwatt-carbon-simplified/src/pages/Editor.jsx)
- **Add State**: Introduce `const [consoleLogs, setConsoleLogs] = useState([]);` to store a rolling buffer of console logs/errors.
- **Update `handleMessage`**:
    - Add a case for `PREVIEW_CONSOLE_ERROR` in the `message` event listener.
    - When a console error is received, append it to the `consoleLogs` state (limiting to the last 20-50 entries to avoid token bloat).
- **Update `handleSend`**:
    - When sending a message (either manual or auto-fix), check if there are `consoleLogs`.
    - If logs exist, append a formatted `[Recent Console Errors]` block to the `textToSend`.
    - Clear `consoleLogs` after sending (or keep them attached to the specific message? Clearing seems safer to avoid stale logs).

### Security & Risks
> [!WARNING]
> **Data Leakage**: Console logs often contain debug information. If the user code logs API keys, PII, or tokens, these will be captured and stored in the database/sent to the AI.
> **Mitigation**: 
> 1. We will NOT allow the AI to *read* `.env` files directly via this channel, but if the user code logs `process.env`, it will be captured.
> 2. We will implement strict truncation (e.g., max 1000 chars per log) and rate limiting (max 20 logs) to prevent Token Flooding / DoS attacks from runaway loops.
> 3. Logs will be wrapped in markdown code blocks to prevent Prompt Injection (treating logs as instructions).

## Verification Plan

### Manual Verification
1.  **Trigger Console Error**:
    -   Intentionally introduce a syntax error or runtime error in the code (e.g., `console.error("Test Error")`).
    -   Or write a `useEffect` that throws an error.
2.  **Verify Log Capture**:
    -   Check if the `consoleLogs` state is updated (using React DevTools or temporary `console.log`).
3.  **Verify Chat Context**:
    -   Send a message to the AI (e.g., "Help fix this").
    -   Observe the network request payload (using Browser DevTools Network tab) to ensure the `messages` array includes the `[Recent Console Errors]` block.
4.  **Verify Auto-Fix**:
    -   Trigger a `PREVIEW_ERROR` (which triggers `triggerAutoFix`).
    -   Ensure the auto-fix request also includes the console logs.
