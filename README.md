# Lipi · IEEE conference formatter

Lipi turns a DOCX or a PDF with selectable text into an editable, two-column A4 paper. Choose a draft or try the built-in sample. Click directly in a title, paragraph, caption or table cell to type. The page reflows after a brief pause. The toolbar includes undo, redo, paragraph styles, an outline, zoom and downloads.

This release contains only the formatter. Other product areas are listed as coming soon.

The home page compares a full draft with its typeset IEEE page. Five animated close-ups show a sentence revision, inserting and resizing a figure, filling a table, typesetting math and typing a reference. Select a chapter, pause or resume, or select Draft or IEEE to inspect the full pages. **Try sample** opens the editable example. The walkthrough reads the bundled sample without loading AI or saving a draft. With reduced motion enabled, select any chapter to see its finished state.

Link directly to an editing chapter by adding `#demo-write`, `#demo-image`, `#demo-table`, `#demo-equation` or `#demo-references` to the home page address.

## Recovery and privacy

**Recently opened** keeps up to 10 editable papers in this browser for 30 days after the last save. The editor stores the contents in IndexedDB. Reload the same tab to recover a draft, or use the back arrow and reopen a saved paper from the home page. Expired copies are removed when Lipi next accesses the list. On shared devices, remove the paper or select **Clear history** before leaving. Other people using this browser profile can open saved papers.

Check the save status in the editor footer. Private browsing, browser storage limits or clearing site data can prevent recovery. Download a copy for permanent storage. Local history does not sync across devices or website addresses.

After a successful import, the optional source and intent questions store only your selections in this browser. After the first export, you can rate the formatter. **Send feedback** opens a GitHub issue draft with your rating and optional comment. You decide whether to post it. Leave manuscript details out of the comment. Lipi cannot see whether a browser download was saved to disk. The prompt follows the file handoff for PDF, Word and LaTeX or a confirmation after printing.

## Edit a formatted paper

Click where the new item belongs in the paper. The **Image**, **Table** and **Equation** buttons insert a block at that position. Undo and redo also work on these changes.

Select text and use **B**, **I** or **U** in the toolbar or the corresponding Ctrl or Command shortcut. Styles carry through to Word, LaTeX and print. New figures and tables include editable captions. Short manuscripts balance across the available columns when there is a safe break.

The importer recognizes clearly structured references, simple lists of labeled measurements under a table caption and standalone summations. It preserves ambiguous text instead of guessing missing bibliographic fields, measurements or formulas.

- **Images**. Choose a PNG or JPEG up to 12 MB and 32 megapixels. Select a standalone picture to drag a corner, use the smaller and larger controls, enter a width in millimetres or choose **Fit**. Lipi preserves the aspect ratio and limits a picture to one column and 152 mm in height. The same manual size is used in Word, print and LaTeX.
- **Tables**. Pick a grid or enter up to 12 columns and 30 rows. Select a cell to add or remove rows and columns. Tab and Shift+Tab move between cells. Tab in the last cell adds a row. The editor adjusts existing merged cells when their rows or columns change.
- **Equations**. Use **Equation** or Alt+=, then type or choose a template. The preview supports common expressions such as `E=mc^2` and `\frac{a}{\sqrt{b}}`, up to 512 characters. Double-click an equation to reopen the editor. New equation labels avoid existing numbers. Only a subset of LaTeX is supported.

A table or formula preserved as a PDF image can be resized as a picture. To change the contents, insert a replacement and delete the old image. Download the paper before closing the tab.

The progress indicator uses browser animations inspired by [ExpoKit's dot loader](https://expokit.in/components). It follows import and export progress and respects the system's reduced motion setting.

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

- In the default preview and static build, the browser reads documents in memory. The static server delivers the app and model. It does not receive manuscript text. There is no analytics, login or account database.
- Readers infer Word structure and PDF reading order, then classify blocks and apply numbering. An optional browser worker compares short ambiguous English headings with examples. It cannot rewrite the manuscript or verify factual claims. Model and runtime assets total about 38 MB on first use. With AI off, no candidates, a timeout or unsupported hardware, rules handle formatting.
- Double-column pagination keeps offsets into editable source paragraphs. Word and LaTeX are generated from that same document model. Exported page breaks can differ between rendering engines.
- The A4 preview measures pictures with their captions, fills space before a moved figure or table with nearby prose, and balances the last page of a multi-page paper when possible. Equations stay in reading order. A large image or a group of merged cells can still leave a gap if it cannot fit safely.
- Download before leaving. Unsaved edits are held in the open tab. The original file stays unchanged.

## Optional online assistance

Use this only on your own computer. The default preview on port 3021 remains browser-only. Online mode runs a separate loopback preview on [port 3022](http://127.0.0.1:3022/). It uses [Nemotron](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b) by default. [Inkling](https://build.nvidia.com/thinkingmachines/inkling-2-mini/modelcard) and [Kimi](https://build.nvidia.com/moonshotai/kimi-k3_1-pro) are experimental alternatives.

1. In your editor, save one `NVIDIA_API_KEY` entry in the user-only file `~/.config/nvidia/agent.env` outside this project. Never put it in browser code, terminal commands or Git. No gateway credential is needed. Restart the preview after rotating a key.
2. Run `Start-Lipi.cmd nemotron`, `Start-Lipi.cmd inkling` or `Start-Lipi.cmd kimi` on Windows and open the address printed in the terminal. With an existing build and Node 24, use `npm run assisted` or `npm run assisted -- kimi`. Stop with Ctrl+C.
3. Choose a PDF or DOCX with AI formatting enabled. Lipi shows the proposed excerpts before sending anything. **Keep private** or Escape continues in the browser. **Share excerpts** sends the displayed text to NVIDIA through the local service once for that import. To include eligible PNG crops, separately select **Also share the pictured excerpts**. Usage depends on your provider plan. Turn off AI for rules alone.

The request can include up to 64 short heading candidates, two equation excerpts and two table excerpts. Each heading is limited to 56 characters and each scientific excerpt to 1,350 characters. These may contain unpublished information. The original file stays in the browser. Only share content you have permission to disclose.

The service accepts heading indices and structured proposals. The browser checks formula symbols, cell values and their positions. Native Word equations and merged cells take precedence. A failed request, invalid reply or timeout falls back to local processing. The service allows 20 seconds for headings or 40 seconds for scientific excerpts. There is no automatic retry or model switching. Keep this service on loopback on a trusted computer.

## Scientific content

- Word imports preserve supported native formulas, inline math and merged cells. Click a typeset formula to edit its linear text. Replacing it discards its old structure. Supported legacy equation previews are read as static artwork. Embedded programs never run.
- For selectable PDFs, column geometry, drawn rules and equation labels guide extraction. Ambiguous displays and tables can remain images of the original region, including the printed equation number. Only text and reconstructed cells are directly editable. Check small source images at a higher zoom.
- The reader filters repeated page furniture and recognizable publisher notices. Preserve the original manuscript for comparison, especially on unusual layouts. The formatter does not check publication rights or verify the scientific meaning of an expression.

## Outputs and limits

1. **Word** creates an editable DOCX with A4 page sections, tables, images and supported equations.
2. **Download PDF** creates an A4 file directly in the browser. The exporter and its Times-compatible Tinos fonts load on first use. Regular text is selectable. Equations, source images and unsupported characters can appear as high-resolution artwork.
3. **LaTeX** downloads a ZIP containing `main.tex` and any extracted figures. Compile with the IEEEtran class installed. Some scripts require a Unicode engine and suitable fonts.
4. **Print** opens the browser print dialog. Select A4 at 100% scale with no headers or footers. The paper supplies its own margins.

Inputs are limited to 32 MB and 120 PDF pages. Scans require text recognition before import. Editable Word charts may need to be saved as images or a PDF. Dense multi-column layouts, vector illustrations, merged cells, complex equations, author affiliations and bibliography boundaries can be misread. Linear equations are retained if structured conversion is ambiguous. The formatter does not guarantee acceptance by any conference.

## Verification

```sh
npm run build
npm test
npm run test:browser
npm run test:editor
npm run test:issues
npm run test:pdf
npm run test:pagination
npm run test:assisted
npm run build:api
npm run test:api
```

The browser test runs against a temporary loopback preview with installed Chrome. Set `BROWSER_CHANNEL=msedge` to use Edge. It generates its own paper, runs browser inference, checks editing and downloads, reads the PDF back, checks phone layout and rejects unexpected network requests.

The editor test covers resizing at reduced zoom, formula entry, table editing, merged cells, undo, downloads and reduced motion. The API test uses a simulated provider and checks consent, quota refusal and the absence of a browser model.

The assisted test uses synthetic documents and simulated replies. For an explicit live check with available credits, run `npm run test:assisted -- --live` or append `nemotron`, `inkling` or `kimi` to select a single model. Live checks only send the hard-coded synthetic heading. Success requires an actual model result, the correct heading in the editor and no fallback.

## AWS Amplify deployment

[Deployment instructions](DEPLOYMENT.md) cover a Gen 3 preview, the Basic plan and optional AI. Run `npm run build:amplify` and `npm run test:amplify`. The separate `.amplify/` output contains the editor and the server routes. `npm run package:amplify` creates a source archive in `output/deploy/`. Extract it before deploying.

The deployed editor reads and formats manuscripts, edits and exports in the browser. Visitors can use browser AI for headings without sharing text or using an application quota. The private preview also supports online checks for selected excerpts after explicit consent. If the provider is unavailable, formatting continues in the browser.

To try this frontend locally with the private key file from the online assistance setup, run `Start-Lipi.cmd api` or use `npm run preview:api` after building. Open [the API preview](http://127.0.0.1:3023/). This preview uses the local loopback service, so approving excerpts uses your provider account. Keep this preview private.

The API preview uses the local loopback server. Amplify uses [the hosted server](hosting/server.mjs), server secrets and an optional database counter. A static upload alone cannot provide those API routes.
