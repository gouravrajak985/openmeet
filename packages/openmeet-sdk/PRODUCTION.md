# OpenMeet SDK - Production Guide

> **Note:** Commands marked with `(root)` run from project root `/openmeet/`.  
> Commands marked with `(sdk)` run from `/openmeet/packages/openmeet-sdk/`.

---

## Pre-Deployment Checklist

### 1. Update Version

```bash
# (sdk) - Run from packages/openmeet-sdk/
cd packages/openmeet-sdk

# Patch release (1.0.0 → 1.0.1)
npm version patch

# Minor release (1.0.0 → 1.1.0)
npm version minor

# Major release (1.0.0 → 2.0.0)
npm version major
```

### 2. Update Base URL

In `packages/openmeet-sdk/src/openmeet.ts`, ensure the default URL is correct (line ~81):

```typescript
return typeof window !== "undefined" ? window.location.origin : "https://openmeet.example.com"; // ← Your production domain
```

### 3. Build the SDK

```bash
# (root) - Recommended: Run from project root
npm run build:sdk

# OR (sdk) - Run from SDK directory
cd packages/openmeet-sdk
npm install
npm run build
```

### 4. Build Everything for Production

```bash
# (root) - Builds SDK + Next.js app
npm run build
```

---

## Publishing to npm

### 1. Navigate to SDK Directory

```bash
# (root)
cd packages/openmeet-sdk
```

### 2. Login to npm

```bash
# (sdk)
npm login
```

### 3. Publish

```bash
# (sdk) - First time (public package)
npm publish --access public

# (sdk) - Subsequent releases
npm publish
```

### 4. Go Back to Root

```bash
# (sdk)
cd ../..
```

---

## Complete Release Workflow

```bash
# Start from project root
cd /path/to/openmeet

# 1. Navigate to SDK
cd packages/openmeet-sdk

# 2. Install dependencies (if needed)
npm install

# 3. Update version
npm version patch -m "Release %s"

# 4. Build SDK
npm run build

# 5. Go back to root
cd ../..

# 6. Copy built SDK to public (or use build:sdk)
npm run build:sdk

# 7. Build full app
npm run build:next

# 8. Commit everything
git add -A
git commit -m "chore: release SDK v1.0.1"

# 9. Publish SDK to npm
cd packages/openmeet-sdk
npm publish
cd ../..

# 10. Push to git
git push origin main --tags

# 11. Deploy to your hosting (Vercel, etc.)
```

---

## Available npm Scripts

### From Project Root (`/openmeet/`)

| Command              | Description                         |
| -------------------- | ----------------------------------- |
| `npm run build:sdk`  | Build SDK and copy to `public/sdk/` |
| `npm run build`      | Build SDK + Next.js app             |
| `npm run build:next` | Build only Next.js (skip SDK)       |
| `npm run dev`        | Start dev server                    |

### From SDK Directory (`/openmeet/packages/openmeet-sdk/`)

| Command             | Description                |
| ------------------- | -------------------------- |
| `npm run build`     | Build SDK (ESM, CJS, IIFE) |
| `npm run dev`       | Watch mode for development |
| `npm run typecheck` | Run TypeScript type check  |
| `npm run clean`     | Remove dist folder         |

---

## Directory Structure

```
openmeet/                           # Project root
├── package.json                    # Root package.json
├── public/
│   └── sdk/
│       └── openmeet.js            # Built SDK (served at /sdk/openmeet.js)
└── packages/
    └── openmeet-sdk/              # SDK package
        ├── package.json           # SDK package.json
        ├── src/
        │   ├── index.ts
        │   ├── types.ts
        │   └── openmeet.ts
        └── dist/                  # Built files (git-ignored)
            ├── index.js           # ESM
            ├── index.cjs          # CommonJS
            └── index.global.js    # Browser IIFE (for CDN/script tag)
```

---

## CDN Access (After Publishing)

Using unpkg or jsdelivr serves the SDK from free CDNs — no bandwidth cost on your server.

```html
<!-- unpkg (always latest) -->
<script src="https://unpkg.com/openmeet-sdk@latest/dist/index.global.js"></script>

<!-- unpkg (pinned version - for production stability) -->
<script src="https://unpkg.com/openmeet-sdk@2.0.1/dist/index.global.js"></script>

<!-- jsdelivr (always latest) -->
<script src="https://cdn.jsdelivr.net/npm/openmeet-sdk@latest/dist/index.global.js"></script>

<!-- jsdelivr (pinned version - for production stability) -->
<script src="https://cdn.jsdelivr.net/npm/openmeet-sdk@2.0.1/dist/index.global.js"></script>
```

---

## Environment Variables

### Main App (.env in project root)

```env
NEXT_PUBLIC_LIVEKIT_URL=wss://your-livekit-server.com
LIVEKIT_API_KEY=your-api-key
LIVEKIT_API_SECRET=your-api-secret
NEXT_PUBLIC_APP_URL=https://openmeet.example.com
```

---

## Security Checklist

- [ ] Tokens generated server-side only
- [ ] CORS configured if SDK hosted separately
- [ ] CSP headers allow your domain for embedders
- [ ] No secrets in client-side code

---

## Troubleshooting

### SDK not loading

```javascript
// Check if SDK loaded
console.log(window.OpenMeet); // Should exist
console.log(OpenMeet.VERSION); // Should print version
```

### Debug mode

```javascript
const meet = new OpenMeet({
  container: "#meeting",
  debug: true, // Logs all postMessage traffic
});
```

### Build errors

```bash
# (sdk) Clean and rebuild
cd packages/openmeet-sdk
npm run clean
npm install
npm run build
```
