# Deploy Retrace with Hugging Face and Vercel

The active [E4 backend](https://ghyoco-retrace-backend.hf.space/api/health)
is already running. For a frontend release, go directly to section 5.

Deploy the E4 prediction API to a **Gradio Space on ZeroGPU**. Keep the
web interface in `frontend/` for Vercel. The root of the Space returns JSON.

**Free hosting eligibility.** Use a personal account in good standing with a
verified email, older than 30 days, and fewer than two existing ZeroGPU Spaces.
Check [Hugging Face's ZeroGPU rules](https://huggingface.co/docs/hub/spaces-zerogpu).
If ZeroGPU is unavailable on your account, use the local demo at the end.
Skip hardware upgrades and credit purchases.

## 1. Choose what to publish

The ready-to-upload archive is `retrace-backend.zip` in the repo root. Extract it
before uploading. The following five files should appear in the Space.

```text
README.md
app.py
requirements.txt
inference.py
retrace-e4.pt2
```

The root README contains the [Space configuration](https://huggingface.co/docs/hub/spaces-config-reference).
For a backend rebuild, use `hf-fix/requirements.txt` in place of the ZIP's
`requirements.txt` after extraction. The original ZIP pins `spaces==0.53.0`
and conflicts with the version injected by the ZeroGPU builder.
The root requirements select PyTorch 2.13.0 for ZeroGPU. The separate
`backend/requirements.txt` installs CPU-only PyTorch for the original local app.
Keep the notebook, FIVES data, other checkpoints, virtual environments, tokens
and local settings out of the upload. A public Space makes its code and bundled
weights downloadable. Choose public for direct browser requests from a
public Vercel site. A private Space needs authenticated access. Keep private
tokens out of the browser.

See [Space visibility](https://huggingface.co/docs/hub/spaces-overview).

## 2. Create the Space

1. Sign in and open [Create a Space](https://huggingface.co/new-space).
2. Select your personal username as owner. Set the name to `retrace` or another
   available name. Keep track of the resulting `username/retrace` ID.
3. Select **Gradio**, the blank template and **ZeroGPU** hardware. Confirm that
   the hardware is free. Keep persistent storage off. Choose visibility as above.
4. Click **Create Space**. The starter page can be empty until you upload the app.
5. Under **Settings**, confirm ZeroGPU is selected. Under **Variables and secrets**,
   add a public variable named `GRADIO_SSR_MODE` with value `false` if the template
   enabled server-side rendering. The app also disables it on launch. No access
   token is required inside the Space.

## 3. Upload using either method

### A. Browser on Windows

1. Right-click `retrace-backend.zip` and choose **Extract All**. Open the extracted
   folder until you can see `app.py`.
2. Open the Space's **Files** tab. Select **Add file → Upload files**.
3. Replace the extracted `requirements.txt` with `hf-fix/requirements.txt`
   from the project. Drag all five files into the uploader. Keep them at the root
   of the Space. If updating a previous deployment, remove any obsolete UI
   files from that Space separately.
4. Check the five paths against step 1. Replace the blank template's README
   with the supplied one to set the Python version, Gradio version and entry point.
5. Enter a commit message such as `Deploy Retrace E4` and commit directly to
   `main`. The Space will build automatically.

[Hub file upload instructions](https://huggingface.co/docs/hub/repositories-getting-started)

### B. Ubuntu terminal from this checkout

Run in Bash on the Ubuntu server. This method uses the existing `uvx` command.
Replace `YOUR_USERNAME` and match the name you chose in step 2. Sign in with the
account that owns the Space. If prompted for a token, create one with write
access to that Space in [access token settings](https://huggingface.co/settings/tokens)
and paste it only into the login prompt.

```bash
cd /home/gyo/agy/DL/segtina/retrace
SPACE="YOUR_USERNAME/retrace"
uvx hf auth login
uvx hf auth whoami
uvx hf spaces info "$SPACE"
```

Confirm the owner and hardware. Then run these commands in the same shell.
The packaging script includes only the five files above. A fresh directory
prevents unrelated files from being published.

```bash
python3 backend/package_space.py
BUNDLE=$(mktemp -d "$PWD/training/retrace-upload.XXXXXXXX")
python3 -m zipfile -e retrace-backend.zip "$BUNDLE"
cp hf-fix/requirements.txt "$BUNDLE/requirements.txt"
find "$BUNDLE" -type f
uvx hf upload "$SPACE" "$BUNDLE" . --repo-type space
uvx hf spaces wait "$SPACE" --timeout 15m
```

Keep the extracted directory for comparison or remove that generated copy once
the upload is verified. For future updates, repeat this block with a fresh
bundle. Ordinary commits to the project repository alone do not update the Space.
See the [Hugging Face CLI guide](https://huggingface.co/docs/huggingface_hub/guides/cli).

## 4. Verify the hosted backend

1. Wait for **Running**. Open the **App** tab, then open the app directly in
   a new tab. Use the actual `.hf.space` URL shown there for API requests.
2. Append `/api/health` to that direct URL. Expect the following on ZeroGPU.

   ```json
   {"ready":true,"model":"E4","device":"cuda","transport":"gradio"}
   ```

   This checks startup and the selected device. A successful prediction is the
   test of GPU allocation. The same endpoint shows `cpu` in a CPU-only local run.
3. Test the API from the repository root. Replace the placeholder with the
   actual Space URL without a trailing slash. This sends the 68_D test photo
   to the hosted model. Use only public examples you have permission to upload.

   ```bash
   export SPACE_URL="https://YOUR-SPACE.hf.space"
   python3 - <<'PY'
   import base64, json, os, urllib.request
   from pathlib import Path

   url = os.environ["SPACE_URL"] + "/gradio_api/call/predict"
   photo = Path("training/dataset/FIVES/test/images/68_D.png").read_bytes()
   body = json.dumps({"data": [base64.b64encode(photo).decode()]}).encode()
   request = urllib.request.Request(url, body, {"Content-Type": "application/json"})
   with urllib.request.urlopen(request, timeout=60) as response:
       event = json.load(response)["event_id"]
   with urllib.request.urlopen(f"{url}/{event}", timeout=180) as stream:
       for message in stream.read().decode().splitlines():
           if message.startswith("event: "):
               kind = message[7:]
           elif message.startswith("data: ") and kind == "error":
               raise RuntimeError(message[6:])
           elif message.startswith("data: ") and kind == "complete":
               result = json.loads(message[6:])[0]
               print(result["model"], f'{result["vessel_coverage"]:.2%}')
               break
       else:
           raise RuntimeError("Stream closed before prediction completed")
   PY
   ```

4. Expect E4 and about **9.75%** vessel coverage. GPU rounding may change
   individual pixels. Coverage measures the area marked as vessels.

## 5. Deploy the static frontend to Vercel

The three files in `frontend/` are the complete site. `app.js` calls the public
Space for health, prediction and the result stream. Keep tokens out of browser
code. On `localhost`, `127.0.0.1` or `[::1]`, the UI uses the local FastAPI
server on the same origin. See the local backup instructions below.

From this checkout, use the [Vercel CLI](https://vercel.com/docs/cli/deploy)
to deploy the current files without pushing the model branch to GitHub.

```bash
cd /home/gyo/agy/DL/segtina/retrace/frontend
npx vercel@latest login
npx vercel@latest deploy --prod
```

1. Sign in through the browser and select your personal Hobby scope.
2. Create a project named `retrace` if available, or select your existing
   Retrace project. Use `./` as the directory when running from `frontend/`.
3. If prompted, choose **Other** as the framework, leave the build command
   empty and use `.` for output. No dependencies or environment variables are
   required. See [Vercel static build settings](https://vercel.com/docs/builds/configure-a-build).
4. Open the production URL printed by the CLI in a signed-out window. Check
   for **Model E4 terhubung**, select a permitted test image, press **Retrace**
   and download the PNG. Only share the production URL after that works.

On Windows, extract `retrace-frontend.zip` into a fresh folder and run the
same two `npx` commands from the directory containing `index.html` with Node.js
installed. With either method, only deploy the three frontend files.

## 6. How inference works

1. **Serving.** Gradio Server exposes health and prediction endpoints. The
   original local FastAPI app still uses `POST /api/predict` with multipart
   field `image`.
2. **HTTP.** The Space takes `POST /gradio_api/call/predict` with a JSON body
   `{"data":["BASE64_IMAGE_BYTES"]}` and returns an `event_id`. A GET to
   `/gradio_api/call/predict/{event_id}` delivers server-sent events. The browser
   reads the first result from the `complete` event or displays the error.
   [Gradio HTTP API](https://huggingface.co/docs/hub/spaces-api-endpoints#rest-api-curl)
3. **Preprocessing.** The server validates one PNG, JPEG or WebP up to 20 MiB
   and 24 MP, corrects EXIF orientation, fits the input to 2048 × 2048 with
   black padding, and detects the retinal field. Grayscale conversion, per-image
   standardization, clipping, CLAHE and gamma correction use the export settings.
4. **Model.** The E4 U-Net with BiFPN and attention gates loads at startup.
   Gradio serializes predictions. Only the forward pass and tensor transfer request
   GPU time. The 15-second reservation is an initial budget, not a measured GPU
   latency. CPU processing and queueing add to the time seen by the user.
5. **Output.** Sigmoid probabilities at or above 0.5 inside the retinal field
   form the mask. The API returns the model ID, inference seconds, coverage
   fraction and a PNG data URL restored to the oriented input size. The frontend
   tints the preview and downloads the original binary mask.

## 7. Troubleshooting and backup

| Symptom | Action |
| --- | --- |
| ZeroGPU missing or payment requested | Verify account age, email, personal ownership, SDK and remaining free slots. Stop at any charge prompt. |
| Build error | Open **Logs → Build**. Check the root README and requirements. Use Python 3.12, Gradio 6.33.0 and torch 2.13.0. |
| Startup error or missing model | Check **Logs → Container** and that `retrace-e4.pt2` sits beside `app.py`. The export SHA-256 is `1452a2bcc1c6bd06af0f021a08dc7efd8023807673447412ea00cd1c78719df7`. |
| JSON appears at the Space URL | Expected for the backend. Open the separate Vercel URL to see the interface. |
| Health says CPU on the hosted app | Verify hardware and check that the root requirements were used. The CPU-only local wheel cannot use ZeroGPU. |
| Quota, queue or connection timeout | Wait and retry once. The browser stops waiting after three minutes. A timed-out request may still finish. Use the local backup for a live demo. |
| A GPU task exceeds its reservation | Check the runtime log first. If it specifically reports a duration limit, adjust `duration=15` in `app.py`, rebuild the ZIP and upload again. Longer reservations use more available quota. |

From the Ubuntu shell, `uvx hf spaces logs "$SPACE" --build` shows the build
log and `uvx hf spaces logs "$SPACE"` shows the runtime log.

### Local backup on this Ubuntu server

The existing local environment already has the CPU dependencies. From the repo
root, start the original app with one worker.

```bash
cd /home/gyo/agy/DL/segtina/retrace
../.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

If presenting from Windows, use a second terminal on the PC and substitute your
usual SSH destination.

```powershell
ssh -N -L 8000:127.0.0.1:8000 gyo@YOUR_SERVER
```

Open [the local app](http://127.0.0.1:8000/) on the PC. Leave both terminals
running during the presentation. Stop each with Ctrl+C.
