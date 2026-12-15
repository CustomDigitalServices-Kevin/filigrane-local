# Filigrane local

Comment fonctionne l'outil : [article en français](https://www.custom-digital-services.com/blog/filigrane-pdf-image-navigateur/?utm_source=github&utm_medium=readme&utm_campaign=filigrane-local) · How it works: [English article](https://www.custom-digital-services.com/en-us/blog/filigrane-pdf-image-navigateur/?utm_source=github&utm_medium=readme&utm_campaign=filigrane-local)

Add a watermark to your **PDFs and images** entirely in your browser. No upload, no server, GDPR-friendly by design. A [Custom Digital Services](https://www.custom-digital-services.com) tool.

Live: https://www.custom-digital-services.com/outils/filigrane/

## What it does

- **Text or logo watermark** on PDFs (via [pdf-lib](https://github.com/Hopding/pdf-lib)) and still PNG, JPG or WebP images (native Canvas). Animated images are rejected.
- **Tiled** or **single** stamp with adjustable size, color, opacity and angle. For PDFs, the tool lists characters unavailable in Helvetica Bold before processing.
- **Live preview** of the first visible PDF page or image. PDF readers can substitute different fonts for Helvetica Bold, so text may look slightly different from the preview.
- **Batch** processing with individual download or a single ZIP. If the PDF font cannot display your text, images are processed and PDFs stay pending. Removing a file excludes it from the download. The extension matches the encoded format, including a possible PNG fallback.
- The default text follows the interface language until you edit it or choose a preset, even if the preset matches the displayed text. English presets include CONFIDENTIAL, COPY, DRAFT and SPECIMEN.

## Utilisation

Ajoutez un texte ou un logo fixe à vos PDF et images fixes (PNG, JPG ou WebP). Les images animées sont refusées. L’aperçu montre la première page visible ou l’image. Pour un PDF, l’outil indique avant le traitement les caractères absents de la police Helvetica Bold. Le rendu peut varier légèrement selon la police de substitution du lecteur PDF.

Le texte initial suit la langue de l’interface. Dès que vous le modifiez ou que vous choisissez un modèle, le texte reste le même si vous changez de langue. Cela vaut aussi pour un modèle identique au texte affiché. Les modèles français sont CONFIDENTIEL, COPIE, BROUILLON et SPÉCIMEN.

Si la police du PDF ne peut pas afficher votre texte, le lot traite les images et laisse les PDF en attente. Si vous retirez un fichier pendant le traitement, il est exclu du téléchargement. L’extension correspond au format produit, y compris si le navigateur utilise le PNG par défaut.

## 100% local

Your files never leave your device. Processing runs client-side; the page ships a strict Content Security Policy (`connect-src 'self'`) that technically blocks any outbound connection. After the first load the tool works **offline** (PWA).

Typical use: mark a copy of a supporting document (passport, ID, diploma) _"reserved for [recipient]"_ to prevent fraudulent reuse.

## Tech

Vite 7 + React 19 + TypeScript strict. Zero copyleft dependency (see the in-app "Third-party licenses" page): pdf-lib (MIT), pdfjs-dist (Apache-2.0), fflate (MIT).

## Development

```bash
npm install
npm run dev          # dev server
npm test             # Vitest unit tests
npm run test:e2e     # Playwright E2E (real files, offline, no network)
npm run build        # production build (tsc + vite)
npm run check:licenses
```

The E2E suite serves the production build statically and asserts, among other things, that **no cross-origin request** is ever made.

## License

[MIT](./LICENSE) © 2026 Custom Digital Services (Kevin Tomas)

## About

Built and maintained by [Kevin Tomas](https://www.custom-digital-services.com/?utm_source=github&utm_medium=readme&utm_campaign=filigrane-local), freelance Power Platform and Microsoft AI consultant (Custom Digital Services).
Try it online: [www.custom-digital-services.com/outils/filigrane](https://www.custom-digital-services.com/outils/filigrane/?utm_source=github&utm_medium=readme&utm_campaign=filigrane-local). More free tools: [www.custom-digital-services.com/outils](https://www.custom-digital-services.com/outils/?utm_source=github&utm_medium=readme&utm_campaign=filigrane-local)
