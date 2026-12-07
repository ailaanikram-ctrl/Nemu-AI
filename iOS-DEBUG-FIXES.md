# iOS Error "The string did not match the expected pattern" - Fixes Applied

## Root Causes Identified

The iOS error occurs when **invalid values are passed to `new Date()` or `.toISOString()`**. iOS Safari is stricter than desktop browsers about Date validation.

### Critical Problem Areas Fixed:

1. **interpreter.js - `combine()` function (line 243-246)**
   - **Problem**: No validation of `time.hour` or `time.minute` before passing to `new Date()`
   - **Fix**: Added validation for time object properties, range checks, and NaN detection
   - **Impact**: This function is called when creating tasks with specific times

2. **interpreter.js - `nextOccurrence()` function (line 608-616)**
   - **Problem**: No validation of input `iso` string before parsing
   - **Fix**: Added ISO string validation, NaN checks, and safe date calculations
   - **Impact**: This function is called when marking repeating tasks as done

3. **store.js - `update()` function (line 107-113)**
   - **Problem**: Uncaught Date creation errors would crash the app
   - **Fix**: Added try-catch around Date creation with fallback
   - **Impact**: Called every time a task is updated

4. **store.js - `addCountdown()` function (line 125-129)**
   - **Problem**: Uncaught Date creation errors would crash the app
   - **Fix**: Added try-catch around Date creation with fallback
   - **Impact**: Called when adding countdown timers

5. **store.js - `migrate()` function (line 39-73)**
   - **Problem**: Date conversions during migration could fail
   - **Fix**: Added try-catch around all Date operations
   - **Impact**: Called once when loading old data

6. **app.js - `savePreview()` function (line 43-50)**
   - **Problem**: No validation of datetime-local input value
   - **Fix**: Added try-catch with user-friendly error message
   - **Impact**: Called when saving tasks from preview

7. **app.js - backup download (line 171)**
   - **Problem**: Date creation for filename could fail
   - **Fix**: Added fallback to timestamp if Date fails
   - **Impact**: Called when downloading backup

8. **app.js - `bindTaskEvents()` repeating task handler (line 69)**
   - **Problem**: No validation of `nextOccurrence()` return value
   - **Fix**: Added null check and error handling
   - **Impact**: Called when marking repeating tasks as done

## Changes Made to All Files:

### supabase.js
- Added comprehensive logging to `api()`, `pushSnapshot()`, `pullSnapshot()`
- Validates URL construction, request/response flow
- Logs full error stack traces

### app.js
- Added logging to `pullOnLogin()`, `sbAction()`, manual Push/Pull, auto-push
- Safe Date handling in `savePreview()`, backup, and repeating tasks
- Error messages shown to user in Malay/English

### interpreter.js
- Safe Date handling in `combine()` and `nextOccurrence()`
- Validation of all input parameters
- Comprehensive error logging

### store.js
- Safe Date handling in `update()`, `addCountdown()`, `migrate()`
- Fallbacks when Date creation fails
- Comprehensive error logging

## How to Test on iOS

1. Open Safari on iOS device
2. Enable Web Inspector: Settings → Safari → Advanced → Web Inspector
3. Connect to Mac, open Safari → Develop → [Your iPhone] → Nemu
4. Try these operations:
   - Sign in and Pull data
   - Create a task with time
   - Mark a repeating task as done
   - Push data to cloud
   - Add a countdown
   - Download backup

5. Check Console for logs:
   - `[supabase.js]` - Supabase operations
   - `[app.js]` - UI operations
   - `[interpreter.js]` - Date parsing
   - `[store.js]` - Data storage

## Expected Behavior Now

- If Date creation fails, the app will:
  1. Log the full error to console (name, message, stack)
  2. Use a fallback (skip timestamp, use `Date.now()`, or return null)
  3. Show user-friendly error message in their language
  4. **NOT crash the entire app**

- All Date operations are now wrapped in try-catch blocks
- All inputs are validated before passing to `new Date()`
- All Date objects are checked with `isNaN(date.getTime())` before use

## Console Logs to Look For

If the error still occurs, you will see:
```
[interpreter.js] combine: Invalid time object
[interpreter.js] nextOccurrence: Invalid Date from iso
[store.js] update: Date creation failed
[supabase.js] pushSnapshot failed: Error name: TypeError
```

The logs will show the **exact line and operation** that failed, making it easy to identify the problem.
