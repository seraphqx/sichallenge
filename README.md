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

## Local contextual wellness coach

The app's video, face landmark, rPPG, model inference, and contextual coaching
stay in the browser. The coach uses local rules over the current, quality-gated
numbers. There is no API route, AI-provider configuration, or network call for
biometric data. Session summaries, calibration values, and research rows remain
in page memory and are cleared when the page is closed; exports are created only
after an explicit download action. Outputs are general wellness text, not
medical advice.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Webcam baseline calibration

Live baseline calibration usually takes 30 seconds and can continue for up to
90 seconds while it gathers 20 signal-qualified samples. During calibration,
the status message gives a specific next step for missing/poor framing, head
motion, lighting, weak pulse signal, or a low camera frame rate. Dim lighting
does not automatically alter exposure, white balance, or display brightness.
You can manually turn on display fill, which restarts calibration because it
changes the camera scene. If lighting is insufficient, use a steady light in
front of you. Camera processing is
throttled to about 20 frames/second to reduce load while retaining adequate
sampling for the prototype's heart-rate band.

## Skin-tone equity and external validation

The face ROI pulse path uses geometric forehead/cheek masks and averages all
pixels inside them. A fixed YCbCr chroma mask is displayed only as a diagnostic;
it does not decide which pixels count. Frame-corner luminance is kept
separate from face-ROI reflectance, so lower reflected facial light alone does
not trigger the room-light gate. A weak measured pulse still pauses readings.

These choices are informed by [Nowara et al. (CVPR Workshops 2020)](https://openaccess.thecvf.com/content_CVPRW_2020/html/w19/Nowara_A_Meta-Analysis_of_the_Impact_of_Skin_Tone_and_Gender_CVPRW_2020_paper.html),
which reports rPPG performance differences by skin type, and the
[MMPD dataset (Tang et al., IEEE EMBC 2023)](https://ieeexplore.ieee.org/document/10340857),
which contains 33 participants with Fitzpatrick types III–VI across varied
lighting and motion. Neither dataset is bundled or used to train this app; the
benchmark panel supports local reference-device comparisons and optional
self-reported subgroup tags. Accuracy across skin tones still requires
independent, sufficiently powered validation; the app does not infer a user's
skin tone or claim demographic equivalence. The [2025 npj Digital Medicine
audit of demographic bias in public rPPG datasets](https://www.nature.com/articles/s41746-025-01973-9)
also informs the app's explicit non-validation warning.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
