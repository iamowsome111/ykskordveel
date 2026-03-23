# Wheel Dashboard Cloud (Next.js)

This project is a Vercel-ready Next.js app with:
- Supabase auth
- per-user trade storage
- IBKR Flex import through a server route
- backup/export tools

## Local run

```bash
npm install
npm run dev
```

## Vercel env vars

Set these in Vercel Project Settings → Environment Variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## Supabase setup

Run the SQL shown in the app under the Setup tab.

## Important

The importer is a working scaffold. You will likely want to refine the XML mapping for options buys/sells, assignments, stock legs, and cycle grouping based on your exact Flex Query fields.
