This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Optional contextual wellness coach

The app's video, face landmark, rPPG, and browser-side model processing stays on
the device. Without configuration, the contextual coach uses a local
rule-based response and sends no vitals to its route. To enable remote
contextual generation, copy `.env.example` to `.env.local` and set
`VITALS_COACH_API_KEY` on the server (never expose it as a `NEXT_PUBLIC_`
variable). Optionally set `VITALS_COACH_ENDPOINT` and `VITALS_COACH_MODEL` for
an OpenAI-compatible endpoint/model, then restart the app.

When a provider is configured, the coach shows a separate consent checkbox.
Only after consent and clicking Analyze are BPM, RMSSD, confidence percentage,
and the selected context tag sent through the app's route to the configured
provider. Video, landmarks, names, and Fitzpatrick research tags are excluded.
The benchmark panel's numeric/tag rows remain in page memory unless explicitly
exported as CSV. Outputs are general wellness text, not medical advice.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
