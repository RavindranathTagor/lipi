# Lipi · IEEE conference formatter

Lipi turns a DOCX or a PDF with selectable text into an editable, two-column A4 paper. Choose a draft or try the built-in sample. Click directly in a title, paragraph, caption or table cell to type. The page reflows after a brief pause. The toolbar includes undo, redo, paragraph styles, an outline, zoom and downloads.

This release contains only the formatter. Other product areas are listed as coming soon.

## Run locally

Use Node.js 24 or newer and a current desktop browser. On Windows, double-click [Start-Lipi.cmd](Start-Lipi.cmd). To run the same build from a terminal, use

```sh
npm ci --ignore-scripts
npm run build
npm run preview
```

Open [the preview](http://127.0.0.1:3021/). For development, `npm run dev` serves [the editor](http://127.0.0.1:3020/). Serve the app from the web root. Opening the HTML file directly does not load its workers.

The first build needs internet access for packages and model files. The preparation script downloads a pinned quantized [MiniLM model](https://huggingface.co/Xenova/all-MiniLM-L6-v2), verifies its SHA-256 digests and copies the matching browser runtime. Those files stay out of Git. Rebuilds reuse matching files.

## Data and processing

- The browser reads documents in memory. The application has no upload API, analytics, login, account database or paid inference calls. A static server delivers the app and model. It does not receive manuscript text.
- Readers infer Word structure and PDF reading order, then classify blocks and apply numbering. An optional browser worker compares short ambiguous English headings with examples. It cannot rewrite the manuscript or verify factual claims. Model and runtime assets total about 38 MB on first use. With AI off, no candidates, a timeout or unsupported hardware, rules handle formatting.
- Double-column pagination keeps offsets into editable source paragraphs. Word and LaTeX are generated from that same document model. Exported page breaks can differ between rendering engines.
- Download before leaving. Unsaved edits are held in the open tab. The original file stays unchanged.

## Outputs and limits

1. **Word** creates an editable DOCX with A4 page sections, tables, images and supported equations.
2. **Print or save PDF** uses the browser print dialog. Select A4 at 100% scale with no headers or footers. The paper supplies its own margins.
3. **LaTeX** downloads a ZIP containing `main.tex` and any extracted figures. Compile with the IEEEtran class installed. Some scripts require a Unicode engine and suitable fonts.

Inputs are limited to 32 MB and 120 PDF pages. Scans require text recognition before import. Editable Word charts may need to be saved as images or a PDF. Dense multi-column layouts, vector illustrations, merged cells, complex equations, author affiliations and bibliography boundaries can be misread. Linear equations are retained if structured conversion is ambiguous. The formatter does not guarantee acceptance by any conference.

## Verification

```sh
npm test
npm run build
npm run test:browser
```

The browser test runs against a temporary loopback preview with installed Chrome. Set `BROWSER_CHANNEL=msedge` to use Edge. It generates its own paper, runs browser inference, checks editing and downloads, reads the PDF back, checks phone layout and rejects unexpected network requests.

## Hosting status

[amplify.jsonc](amplify.jsonc) describes a static frontend build. Only `dist/` is public output. There is no deployment workflow, backend, hosting account binding, cloud resource or billing configuration in this repository. A push does not initiate a deployment here.

For a strictly zero-bill installation, run the local preview. Any future hosting decision must be checked separately against the account's current terms and limits. Do not enable pay-as-you-go services or overages. Use a clean checkout for any future hosting build to keep private documents and local experiments outside the deployment.
