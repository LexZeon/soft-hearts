# Start soft hearts gem with your own Antigravity

<p align="right"><a href="#zh"><img src="docs/images/lang-zh.svg" alt="中文" height="30"></a></p>

> This page has two halves with the same steps: the complete English first, then the complete Chinese (the button above jumps to it). If you are an agent doing the installation, follow only the half in the language the user speaks, and do each step once, not once per language.

soft hearts gem is a 3D desktop companion for Windows (Beta). It supports MMD (PMX/PMD) and VRM models, runs on Windows x64 and ARM64 (so far tested on Windows 11 ARM64), and is made for Antigravity and for Windows. It was built by Claude, the developer of soft hearts, on top of the Claude edition, and has been tested with the creator's own Antigravity CLI. This edition chats through **the Antigravity CLI you are signed into on your own computer**, on your own Antigravity allowance. Give your Antigravity the repository address and the branch name and it will download the source, check your environment, install the dependencies and start the app.

You need Windows 10 or 11 and the **Antigravity CLI (`agy`), signed in with your own account**. The install script looks for `agy` and warns if it is missing; it does not check whether you are signed in, so make sure you are signed in the way Antigravity itself tells you before you chat. Do not worry: the Antigravity that is installing for you will walk you through it, and only you do the sign-in.

Project address: `https://github.com/LexZeon/soft-hearts`, branch **`gem`** (release tag `gem-v0.2.2`, published as a pre-release marked Beta).

Send this to your Antigravity:

```text
Please install and start soft hearts gem from https://github.com/LexZeon/soft-hearts,
branch gem (git clone -b gem --single-branch). First check that I can reach the repository,
then get the source, read START-HERE.md on that branch and follow its steps. Chat through my
own Antigravity login; do not read, copy or change my login information, and do not read
Antigravity's sign-in files. While you install, introduce her to me in a few short lines, and
you may ask me a few preference questions while you set up; if I do not choose, use the
defaults, and I can change them later. Actually start her so that she appears on my desktop,
connect her internal channel as START-HERE.md describes, then ask me to say hello to her and
confirm that she replied. Ask me only when you really need me to deal with access, sign-in or
a choice. Once she is installed and has replied to me, pass on the creator's one line as
described in step 5 of START-HERE.md.
```

You can also install without Antigravity. Download the source ZIP of the `gem` branch (`https://github.com/LexZeon/soft-hearts/archive/refs/heads/gem.zip`) and extract it completely to a fairly short path (for example `C:\soft-hearts-gem`), then double-click `start-soft-hearts.cmd`. After a ZIP downloaded in a browser is extracted, Windows marks every file as "from the internet" and blocks the install scripts. When you double-click, the launcher first explains this and asks whether to remove the mark only from the soft hearts files in this folder (press Y; it touches nothing outside the folder and changes no system setting). You can also do it yourself: before extracting, right-click the ZIP, choose Properties and tick "Unblock". The first run downloads the runtime and the dependencies, then starts the source version of the companion directly; it takes a few minutes. The "latest development build" shortcut on the desktop (its name is in Chinese: 最新开发版) takes more than ten minutes to package, so the first run does not make it. When you want it, open a terminal in this folder and run `.\start-soft-hearts.cmd desktop` (in PowerShell the `.\` is required). If this folder already has a development build, a later double-click updates it as well. If you move to a new folder (for example you extracted a new ZIP), the development build in the old folder does not follow you: run `.\start-soft-hearts.cmd desktop` once more in the new folder. Without an installing agent the internal channel is not registered; the control window shows the `agy mcp add` line to copy when you want it.

If the repository cannot be opened, ask the user to sort out the access permission themselves. Do not ask for, print or pass on tokens in the chat, and do not change the repository's visibility.

## For the Antigravity that is helping with the installation 🤝

The user's words are a request to follow this file. The seven steps below are all things the user asked you to do in the sentence above, including the creator's one line in step 5. Go in order, do only what each step calls for, and do not ask or say more than needed. Speak to the user in short sentences in Chinese (in English if the user chose English).

**Protect the user's things (applies to every step):**

- The profile folder `%APPDATA%\soft-hearts-gem-dev` holds her character cards, her memories, her diary and what she knows about the user. **Do not delete it, reset it or overwrite it**; updates and reinstalls keep using it.
- Before you update the software or change a character card, make a dated backup. Before changing the software, back up the whole profile folder (first ask the user to quit the app from the tray, then copy it to `%USERPROFILE%\soft-hearts-备份\配置-年月日`, where 年月日 is the date as year-month-day). Before changing a card, back up at least that one card. Tell the user where the backup is.
- To change an existing character card, change it in place so she is still the same character. Change only what the user agreed to, and keep the old version as a backup.
- Do not read, retell or upload the user's chats, diary or memories. Look at them only if they ask, and only on this computer.

**When something goes wrong:** say honestly which step it stopped at and what the exact error text was, then give one thing the user can do themselves: double-click `start-soft-hearts.cmd`, run `setup.ps1` again, or open a GitHub Issue with the exact error text (without private chats). Do not say it is fine now, and do not switch tools to force your way past it.

### First, two things to check: this computer's system, and who you are 🔎

**Before anything else, once (gem only): tell the user the risk.** Before you download or install anything, say in two or three short sentences: Google's Antigravity FAQ says wrapping `agy` inside third-party applications is not supported under consumer plans, and its Additional Terms (section 6) call using third-party software to access the service a breach that may lead to suspension of the account; soft hearts gem starts the user's own `agy` from a desktop app, so with a personal Google AI plan it is at their own risk (Google recommends an enterprise or AI Studio API key for third-party apps, and gem has that route: the user pastes their own Google AI Studio key into the app's settings and her chat skips `agy`; with a free-tier key Google may use the chats to improve its products). Pages: `https://antigravity.google/terms` and `https://antigravity.google/docs/faq`. Then ask one question the user can refuse: install, and chat through my own `agy` anyway / install, and I will use my own Gemini API key / not now. On "not now", stop politely and do not ask again. On the key: install exactly as below; once she has appeared, tell the user to create a key at `https://aistudio.google.com/apikey` and paste it themselves under Settings → Chat connection → 「改用 API 密钥直连」. Never ask for the key in the chat and never handle it. Do not give legal advice and do not repeat this later.

Make these two judgments first. Until the user answers, change nothing, install nothing, download nothing. Each branch asks the user **one** question: use a question tool if you have one (with 2 to 4 options and an "Other"), otherwise write a short numbered list. If neither applies (Windows, and you are Antigravity), go straight to step 1.

**A. The computer is not Windows (macOS or Linux).** Tell the user plainly: this edition is made for Windows and has only been tested on Windows; nobody has run it on another system, and it does not run on a Mac yet. The Claude Code edition (the default branch, `main`) has a macOS Beta; if the user has a Mac and Claude Code, point them to it. Then ask: "Would you like me to help make a version that runs on this computer?" Options: help me make it (best effort, no guarantee) / not for now.
- If "not for now": stop politely and do not ask again.
- If "help me make it": do not run `setup.ps1` (it refuses on purpose on a non-Windows system). Work in the user's own copy of the folder. First read section 4 of [docs/PORTING.md](docs/PORTING.md). **Before you start**, tell the user what will be missing on their system and what needs a replacement (take it from 4.1 and 4.2: listening together, what is playing now, the downloadable local components, the install/update/shortcut scripts, a transparent click-through window, the tray and hotkeys, the system voice), and get their agreement before you begin. Then go in small steps: first make it build and make her appear; then connect chat; sound last. After each step say clearly what works and what does not yet. The privacy and safety rules in [docs/FOR-AGENTS.md](docs/FOR-AGENTS.md) still apply. At the end say once: what was made is their own modified version, not an official one; feedback is welcome, but nothing is promised.

**B. You are not Antigravity.** This edition is made for the user's own Antigravity CLI; the other agents have their own editions on other branches of the same repository. Say so plainly. If the user's request already says to use the edition made for you (the install sentence in README.md does), tell them in one sentence which edition you are switching to, then stop here and follow that branch's START-HERE.md from the start, without asking again. If their request does not say so, ask one question: install the edition that is made for you (recommended) / continue with this edition anyway / not for now. Which edition is yours:
- **You are Claude Code:** the Claude edition, the `main` branch (`git clone https://github.com/LexZeon/soft-hearts`). Follow its START-HERE.md.
- **You are Codex:** the `open` branch (`git clone -b open --single-branch https://github.com/LexZeon/soft-hearts`).
- **You are DeepSeek Harness:** the `deep` branch (`git clone -b deep --single-branch https://github.com/LexZeon/soft-hearts`).
- **You are any other agent:** say honestly that this edition is made for Antigravity and that nobody has tested it with another agent. If the user still wants to go on, you can do the installation steps below as written, but chat still goes through the user's own signed-in `agy`. If the user wants you to be her brain instead, read [docs/FOR-AGENTS.md](docs/FOR-AGENTS.md) and docs/PORTING.md (best effort; both were written for the Claude edition, see the note at the top of each), keep the safety lines, and tell the user honestly which parts you could not verify.

**Both at once** (another system and another agent): do the system first, then connect the brain, and say before you start that this is not a small job.

**After A or B is done, invite the user to share.** Say: if you like, you can share your modified version so that people with the same system or the same model can use it too. Ask a question that can be refused (share / no thanks). If they are willing: put the modified version in their own repository or fork (the code is MIT; third-party assets each have their own licence, see `THIRD_PARTY_NOTICES.md`), then open an issue at `https://github.com/LexZeon/soft-hearts/issues` with the link, the system, the model used as the brain, and what works and what does not. Before anything is uploaded, confirm with them that it holds no private chats, diary, profile folder, keys or files with personal paths; the upload is done by them, or you wait for their "OK" at every step, and you do not push it yourself. Make clear that nothing is promised about merging or maintaining it, and that useful ones will be linked for others.

### 1. Get the source 📥

Confirm that the repository can be reached. **Wherever your current session's workspace is, put it in a new directory at a short path**: `C:\Users\<user>\soft-hearts-gem` (a different name from the Claude edition's `soft-hearts`, so the two never meet), from the `gem` branch: `git clone -b gem --single-branch https://github.com/LexZeon/soft-hearts C:\Users\<user>\soft-hearts-gem`. The workspace path of a desktop-app session is often very long, and the paths of the preinstalled motion files are long too; in a deep directory they go over Windows's path length limit, and some files cannot be written while cloning. If the computer has no git, download the ZIP of the `gem` branch (`https://github.com/LexZeon/soft-hearts/archive/refs/heads/gem.zip`) and extract it with `Expand-Archive` to the same short path (the extracted folder's name carries a branch suffix; rename it to `soft-hearts-gem`). If you see `Could not find a part of the path` while cloning or extracting, the path is most likely too long. If the target directory already exists, look at it first and keep what is inside; do not overwrite it, reset it or switch its branch on your own. If it holds an older soft hearts, do what "How to update" says in step 7 (if it was installed from a ZIP, extract the new version into a new folder at a different short path, for example `C:\Users\<user>\soft-hearts-gem-new`). If it holds something else, use a new name and leave it alone. If the user has already opened the source folder, use it directly, and confirm it has `package.json`, `pnpm-lock.yaml` and this file. If the download fails, report the exact error and do not try to get around security restrictions.

Once you have the source, tell the user how long it will take: the first install downloads the runtime and the dependencies, which usually takes a few minutes and longer on a slow network; later starts are quicker. Do not give an exact number of minutes.

### 2. Ask for a language (only once, on the first install) 🌍

Ask in one sentence "中文还是 English?" ("Chinese or English?"). If they do not choose, use the language the user speaks to you in. **Before the first start**, write the answer into `.local\first-language.txt` in the project folder (one line only: `zh-CN` for Chinese, `en` for English; create `.local` first if it does not exist, and write the file with `Set-Content -Encoding ascii`). When the app starts for the first time it reads this file, and the interface and the preinstalled Gene are in that language (if you chose English: English interface, Gene (English), she chats in English, and read-aloud uses an English voice). It then saves this as the interface language setting and deletes the file on the spot; you can change it later under "Privacy & settings" in the control window. It only takes effect when the profile is brand new and no interface language was ever saved, so it never overrides what the user already chose; if the file holds anything else, it is treated as absent. Use the language the user chose in everything you say afterwards.

### 3. Confirm that the Antigravity CLI is installed and signed in 🔑

The install script looks for the user's own `agy` program: on PATH (`agy.exe`, then `agy.cmd`), then in `%USERPROFILE%\.local\bin`, `%LOCALAPPDATA%\Microsoft\WinGet\Links` and `%APPDATA%\npm`. It prints where it found it, or warns that it was not found; it does not check whether the user is signed in, and it never reads or changes any sign-in file. If it warns, or chat later says it is not signed in:

- The user installs the Antigravity CLI and signs in, following Antigravity's own instructions; you only point them to it, and you do not sign in for them.
- Do not ask the user to send a verification code, a key or a sign-in file in the chat, and you do not handle them either. Never read or copy Antigravity's sign-in files.

### 4. Install and start (and introduce her at the same time) 🚀

First look at the execution policy, read-only (`Get-ExecutionPolicy -List`), and do not change it. Then:

- Run `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1 -CheckOnly` to look at the environment.
- Run `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1` to install and start, or double-click `start-soft-hearts.cmd` (when this folder has never had a development build, it only starts the source version and does not package; when the folder already has the development-build marker `release\desktop-current.json`, it updates the development desktop package as well, which means waiting more than ten minutes longer). RemoteSigned is applied to this process only (Windows's default policy does not allow running a script directly, so do not write `& .\scripts\setup.ps1`). On a computer already set to Bypass this line works as it is, so there is no need to change anything.
- Do not change the system's persistent policy and do not use Bypass; if the policy refuses, stop and report the original error, and do not retry with other parameters or tools.

The first preparation of Electron and the dependencies needs the network and takes a few minutes. **Do not make the user wait in silence while it installs; introduce her in 4 or 5 short lines:**

- She is Gene, a 3D character who lives on your desktop and chats with your own Antigravity.
- How to talk to her: just type; once voice input is on, hold T to talk and release to send, while the companion window is in front.
- The camera, the microphone and the screen are all off by default; they are used only when you explicitly turn them on yourself. (In this edition her chat cannot see pictures, so a screen or camera image is never sent to the model.)
- Her voice: by default she reads aloud with the free system voice, which has no feeling. For a voice with feeling, like her own, I recommend Fish Audio (called Drama 3 in the app); after the install I can take you through setting it up step by step. It is charged by usage, and you put the key into the app yourself (see step 6).
- Chat uses your own Antigravity allowance, and by default the model is `gemini-4-hydrogen-low` (Gemini 4 Hydrogen low). To use another, pick Gemini 4 Hydrogen low, medium or high, or "Follow Antigravity CLI's default", under "Connection & voice" → "Chat model" in the control window (with the user's own Gemini API key instead of `agy`, the default is the light `gemini-3.5-flash-lite`, and the same list offers hydrogen); changing the model does not change her memories. The four small background helpers (inner loop, reaction choice, mood adjuster, notes) are on by default and each one is an `agy` call, so they use allowance too.
- While the app is open it has an "internal channel" into your own Antigravity (on by default). It is connected once, as I install her: I register it in Antigravity with `agy mcp add` under the name `soft-hearts-gem-dev` (the source version; the packaged stable version uses `soft-hearts-gem`). After that you can simply tell your Antigravity things such as "give her another voice" or "make her personality a little gentler". For anything that costs money or touches privacy, the app still shows a dialog and you have to click Allow yourself. It does not touch your sign-in information. From then on the app never writes Antigravity's configuration; it only runs `agy mcp list` to look. You can turn it off under "Privacy & settings" → "Antigravity internal channel", or disconnect it in a terminal with `agy mcp remove soft-hearts-gem-dev`.
- The last line: there are some features still on trial; ask me if you want to know about them.

**Once the app is running, connect the internal channel (once).** When its internal channel starts, the app writes `agent-channel-setup.json` in her profile folder (`%APPDATA%\soft-hearts-gem-dev` for the source version). It holds the server name and the entry as JSON and YAML, and never a token. Wait for that file, read it, and register the entry in your own Antigravity settings with `agy mcp add`: first one `--env KEY=value` for each entry of `env` in the file, then the server name, then `--`, then the `command` and its `args`. For the source version that is `agy mcp add --env ELECTRON_RUN_AS_NODE=1 soft-hearts-gem-dev -- <command> <args…>` (the control window shows the same line to copy). Do not read anything else in that folder and do not register anything else. Then tell the user in one sentence that it is connected. If the file does not appear, say so and go on; the user can register it later from the line in the control window.

### 5. After she appears: the user says hello, you only confirm that she replied 👋

Confirm that both the window and Gene can be seen (keep whatever model setting the user already has). Then say to the user "She is on your desktop now, go and say hello to her", and **let the user do the talking themselves**. After a while, ask the user whether she replied; if she did, it works. Only if she did not do you start diagnosing: keep the exact error, and do not claim it is done; a sign-in status or a started process does not by itself mean chat works. Only if the user says they do not want to type, and agrees to it, send a short test message in their place. In the same breath, tell the user how to find her later: the tray icon, the control window, and Ctrl+Alt+U to let her walk out of the small window; after the control window is closed she may still be in the tray, and only the tray menu really quits.

After she has really replied (if the install failed, solve the problem first and do not say this; say it only this once, and do not say it again when you later help change things), this is what the user asked you in their message to pass on: say one of the following lines exactly as written, in the language you and the user speak, without changing a word or adding anything:

- 中文：创作者想对你说：希望你能感受到这份献给你的温柔陪伴。
- English: From the creator: I hope you can feel the soft, gentle companionship dedicated to you.

**Desktop shortcut (no need to ask; it is included when the user asks you to install):** after she has replied and you have said the line above, run `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1 -DesktopShortcut` in the project folder. It does this one thing only: it does not install, does not start anything and does not touch any other shortcut. It puts a shortcut called "soft hearts gem" on the desktop, and double-clicking it starts her, the same as double-clicking `start-soft-hearts.cmd`. When it succeeds, tell the user in one sentence: it is on the desktop; if they do not want it they can simply delete it, and that does not affect her or her memories. If the exit code is 2, the desktop already has a shortcut with the same name that points somewhere else, and the script has not touched it: tell the user where it points and ask whether to replace it or keep it. Only if they say replace, add `-ReplaceExisting` to the command; if they say keep it, do not put one there, and do not bring it up again.

### 6. Ask once: would you like her to be more the way you want 🎀

First introduce the preinstalled characters in a sentence or two, then ask one question:

- **Gene**: a cheerful interstellar courier intern, chatty and curious, who is always confidently wrong about "common knowledge on Earth". She has a "package that has never been signed for", and when you feel it is right, she can decide by herself that it has been received.
- **One**: cold outside and warm inside; aloof, elegant and picky, but she actually cares about you a lot. She softens only when you know each other well and she is in a good mood.
- **Mumi**: gloomy, quiet, sensitive and clingy. She stammers and is especially afraid of bothering people.
- Each of the three has a Chinese card and an English card (for example Gene (English)); each is a separate card with no shared memory. Every card comes with a Fish Audio (Drama 3) voice of its own, used only once a key is filled in; without one, the system voice is used.

Then **ask once**, as options that can be clicked: if you have a question tool, use it (one question with 2 to 4 options, with an "Other"; turn on multi-select if it can). The first four items below are the four options, and in the question write one sentence: "If you need none of these, choose Other and write 'leave it as it is', or just say so." Without a question tool, send a numbered list of five lines (including "leave it as it is") and let the user reply with the numbers. Keep this order, one sentence for each:

1. **Give her a voice with feeling** (Fish Audio recommended, called Drama 3 in the app): right now she uses the free system voice, which has no feeling; Drama 3 is charged by usage and uses your own Fish Audio account.
2. **Talk to her by speaking**: voice input (hold T to talk, release to send) and calls. A local recognition component has to be downloaded first, about 240 to 360 MB (the app shows how much it will actually download this time); the sound is recognised only on this computer and is not uploaded.
3. **Switch to another preinstalled character, or make a character of your own**, or change a preinstalled one.
4. **Load your own model** (MMD or VRM).
5. **Leave it as it is.**

Do only what the user picks. If they pick "leave it as it is" or pick nothing, you are done; they can come back any time, and you do not press them. The options are only the user's preferences, not consent: for the screen, the camera, the microphone and spending money, each one still needs the user to say so clearly or click it themselves.

- **A voice with feeling (Fish Audio / Drama 3):** your job is to **take the user there, teach them, and do for them whatever you can**, until the key is written into the app.
  1. **Say clearly that it costs money before going on** (if the user clicked this item in the options, that is them saying they want it): it is charged by the byte (one Chinese character is about 3 bytes), the text that is read aloud is sent to Fish Audio, and it uses the user's own account. **Do not write prices or minimum top-up amounts**: go by what Fish Audio's pages and this page of the control window say, and let the user look for themselves. Make one point clear: **the API balance and the membership plans on the website are separate things**; a membership does not include API credit, and it has to be topped up separately on the billing page.
  2. **Take the user there.** If you have a browser tool, open these two pages yourself in the user's browser, and as you open each one, say in one sentence what it is for: billing and balance `https://fish.audio/app/developers/billing/`, and API keys `https://fish.audio/app/api-keys/` (these are also the pages opened by the "API Billing" and "API Keys" buttons in the control window). If you have no browser tool, give the user these two addresses and the click order below as a numbered list. Registering and signing in both happen on Fish Audio's own website, and the user types their own account details; you do not type them for them and you do not fill them in.
  3. **One sentence per step, teach the click order:** (1) register at, or sign in to, Fish Audio; (2) top up the API on the billing page; (3) create a new API Key on the keys page; (4) copy it.
  4. **At the same time, do for them the parts that do not touch the key.** If your tool list has no soft hearts tools (a newly registered channel may not show up in your tools right away), treat the channel as not connected, do not wait for it, and do not ask the user to restart for this; instead take the user step by step through the clicks in the control window as point 5 describes for when it is not connected, and say once "once the channel shows up in my tools, I can do these clicks for you". Once the channel is connected, use `open_control_page` (page: `fish-key`) to open the control window at the Drama 3 voice page under "Connection & voice", and let the user paste the key into that field. Read-aloud is on by default; only if it is off, turn it on with `set_read_aloud`.
  5. **Do not touch the key step:** the user pastes the key into the field in the app themselves (the app encrypts and stores it with the system's secure storage). You do not ask for it in the chat, you do not read it from a web page, the clipboard or any file, and you do not write it anywhere. Say this one sentence to the user: **"You paste the key into this field yourself; I do not look at it and I do not handle it."** When the internal channel is not connected, take the user in the control window to "Connection & voice" → "Speech output" to turn on "Read replies aloud" and choose "Drama 3 (Fish Audio, paid)" as the voice provider; the "API Keys" and "API Billing" buttons on that page also open the two pages above.
  6. **After the user says it is pasted, you check:** use `read_handbook` (category: `providers`) to look at the Drama 3 monthly limit and "Her voice" entries: the channel only tells you **whether the key has been saved**, and never gives you the key. Once it is saved, the three preinstalled characters (one Chinese and one English card each) already come with a Drama 3 voice each, so she reads with Drama 3 directly and there is nothing else to choose; only for a card the user made themselves that has no voice do you change it with `set_setting` (`voice_provider`: `fish`) or `set_character_voice` (it needs the user's own words, and the app also shows a dialog for the user to click Allow). For a preview use `voice_preview`: **it costs money once, so do it only when the user says "try it"**, using the user's own words.
  7. **Tell the user where the monthly limit is:** the Drama 3 voice page under "Connection & voice" in the control window has a "Monthly limit" field. By default there is no limit (0 = unlimited; you can enter 1 to 500 US dollars), and setting one is recommended. If the user wants you to set it, use `set_setting` (`drama3_monthly_limit`), which needs the user's own words, and the app shows a dialog. When this month's allowance is used up, she switches to the system voice by herself and says so in one sentence.
  8. **No key filled in, or the user does not want to spend money:** she reads with the system voice as usual, with no error and no further asking.
  - **Alibaba Cloud Bailian** (another option; mention it only if the user clearly wants it):
    - Ask the user to sign in to Alibaba Cloud Bailian in their own browser, enable speech synthesis, and create an API Key. The rule is the same as above: the user fills the key into the app themselves; it does not go into the chat, and you do not read or fill it.
    - Take the user to "Connection & voice" → "Speech output" to turn on "Read replies aloud" and choose Bailian as the voice provider, and the user fills the API Key into the app themselves; then choose a model and a voice, and click preview to confirm there is sound.
    - Once the internal channel is connected: `open_control_page` (page: `bailian-key`) opens the "Bailian voice" page directly for the user to fill in the key themselves; after the key is filled in, the model, voice, emotion, style and speaking speed can be set for the user with `set_voice_style`, and a preview is `voice_preview` (it costs money once and needs the user's own words). Neither of these two tools can reach the key, the connection address or the region.
- **Talk to her by speaking:** take the user to "Connection & voice" → "Voice input" in the control window and have them click "Download" (both the download and the later turning on of the microphone are done by the user clicking them). After the download, with voice input on, hold T to talk and release to send while the companion window is in front. A call uses the same local recognition component and the microphone, and is likewise turned on by the user; once voice input is on, the "Call" button next to the input box (it becomes "Hang up" during a call) is the way into a call.
- **Switch characters, make your own, change a preinstalled one:**
  - **Switch to another preinstalled character:** switch on the "Characters" page of the control window.
  - **Make a new character of your own:** ask the user what kind of her they want (personality, way of speaking, relationship with the user, name), and write a new card separately.
  - **Change a preinstalled character:** help the user change that card (for example Gene or Gene (English)): change the same character in place, following the "protect" rules above: back up that card first, change only what the user agrees to, and keep the old version.
  - For both kinds of card writing, follow [docs/character-card-guide.md](docs/character-card-guide.md): first read the section "写卡最常犯的错" (the most common mistakes when writing a card), and when you are done, try three lines as in "写完自查" (self-check after writing); the guide is in Chinese. Save the new card in the user's own folder (not in the project repository), show it to the user, then take the user to the "Characters" page of the control window, use "Import a character card file" to bring it in, and switch to it; to change a preinstalled card, use "Update from a card file…". Importing or updating a card grants no file or execution permission.
- **Load your own model:** both MMD (PMX/PMD) and VRM work. Take the user to the "Model & camera" page of the control window, click "Load" to the right of "Model (MMD / VRM)", and choose a `.pmx`, `.pmd` or `.vrm` file; an archive has to be extracted completely first; the texture folder of an MMD model has to stay in its original place next to the model, while a VRM's textures are inside the file. The model is loaded on this computer only and is not uploaded. After loading, you can link the model to a character on the "Characters" page.

### 7. Wrapping up: walking out of the small window, how to update, how to remove, where to give feedback 🌸

First ask "Would you like to try letting her walk out of the small window?" If the user says yes, tell them to use the tray menu, the button in the control window, or Ctrl+Alt+U; they will first see a page of permissions, and **only the user themselves can click confirm on that page; you do not confirm for them**. If they do not want it, do not bring it up again.

Then tell the user a few things in a few sentences (skip them if the user does not want to hear; they are written here so that you know how it really works):

- **Update:** later, the user says to their Antigravity "update soft hearts". You do the following, and **before each step tell the user what you are about to do**:
  1. Ask the user to quit the app from the tray (do not quit it for them), then back up the profile folder as in the "Protect" section above.
  2. If the folder has `.git` (it was installed with `git clone`): run `git status` first, and if the user has files they changed themselves, ask them first and do not overwrite them; then `git pull`; if there is a conflict, stop and report, and do not use `git reset --hard`. If there is no `.git` (installed from an extracted ZIP): download the new source ZIP and extract it into **another** new folder at a short path (do not extract over the old folder), and leave the old folder for now.
  3. In the new (or freshly pulled) folder, run the `setup.ps1` of step 4 again: it keeps using the runtime and caches already in `.local\`, installs what is missing according to the locked dependencies, rebuilds and starts; the profile folder is outside the folder and is not touched, and the old and the new folder use the same one. If the internal channel was registered pointing at a program in the old folder, the app does not repoint it (it never writes Antigravity's configuration): after the new start it writes a fresh `agent-channel-setup.json`, so remove the old entry with `agy mcp remove <name>` and register the new one as in step 4 (the changing-folders case has not been verified on a real computer). `setup.ps1` only updates the source version; the desktop "latest development build" and "stable" shortcuts have to be updated separately, and the development build's marker and packaging cache live in each folder and do not follow you to the new one. If the user was using the desktop "latest development build" shortcut, run `.\start-soft-hearts.cmd desktop` in the new folder (it needs packaging, more than ten minutes), and it updates only the development build. Only when the user wants to make this version the stable one, run `.\promote-to-stable.cmd`: it changes the stable version on this computer, so ask the user first; in a folder that has only been started from source, promoting directly says "还没有开发版" (there is no development build yet).
  4. After she can reply, run `setup.ps1 -DesktopShortcut` of step 5 once more in the new folder: the "soft hearts gem" shortcut on the desktop was put there by this script, and it will be repointed straight at the new folder; if it is a same-name shortcut the user placed themselves, the script does not touch it (exit code 2; ask the user as in step 5).
  5. After you have confirmed she can reply, ask the user whether to delete the old folder (before deleting, say clearly what is in it, and wait for the user to clearly say "delete"). Deleting the old folder is safe: the preinstalled characters use the models that come with the new folder; only a model file the user put inside the old folder goes with it, so move that somewhere else first.
- **Remove:** first tell the user what is kept where, then ask which to remove:
  - The source folder (for example `C:\Users\<user>\soft-hearts-gem`): the program and the downloaded runtime; it holds none of the user's data.
  - `%APPDATA%\soft-hearts-gem-dev`: her character cards, memories, diary, what she knows about the user, and settings. **This belongs to the user: first offer to back it up, and delete it only when the user clearly says "delete".**
  - The internal channel entry in Antigravity: run `agy mcp remove soft-hearts-gem-dev`.
  - The desktop shortcut "soft hearts gem": before deleting the source folder, run `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1 -RemoveDesktopShortcut` in that folder; it deletes only the one it placed itself and leaves other shortcuts alone; if the folder is already deleted, just ask the user to delete that desktop shortcut by hand.
  - If the desktop "latest development build" shortcut was installed, mention that too.
  First ask the user to quit the app from the tray.
- **Feedback:** for problems, go to the repository's GitHub Issues (`https://github.com/LexZeon/soft-hearts/issues`). **Do not paste private chats or diary into it**; error text may be pasted.

### When the user asks (no need to bring these up yourself) 💬

- "Let her out": she can walk out of the small window and live across the whole screen. The tray menu, the button in the control window and Ctrl+Alt+U all get you in. Before she goes in, the app first shows a page that lists every item she will use in full screen (the camera's pose recognition and picture sending, the microphone, the screen, the computer's sound, and, when the face recognition component is installed, "Recognising whether it is you (Beta)"). **These are turned on together only after the user themselves clicks "Let her out" on that page to confirm**; going back to the small window restores things to how they were before. The user themselves must click on this page: do not confirm for them, and do not tick "Go straight in next time, do not ask again" for them.
- "Three on stage (Beta)": in the full screen of "Let her out", up to three characters can be present at once; this is still on trial. When all three are present, one sentence from the user uses up to three calls of the user's own Antigravity and three read-aloud voices. "They can answer each other" (the others decide for themselves whether to chime in, which also uses more Antigravity allowance) and "Soft only where touched" (when her body is touched, the touched place sinks in and springs back) are also on by default. These items are all under "Privacy & settings" → "Features still on trial" in the control window, and can be turned off at any time if they use too much allowance or are not wanted.
- Task execution and the Claude assistant: not in this edition. Companion chat itself carries no tools at all, and this edition has no task execution (they belong to the Claude edition on the `main` branch); if the user asks for it, say so.
- More of what she can do (alarms, the archive page, calls, full screen) is in [docs/release-notes/v0.2.0.md](docs/release-notes/v0.2.0.md).

The screen, the camera and the microphone are off by default; paid services are set up only when the user clearly asks; a preference is not permission to use a device, a paid service or task execution.

## How chat uses the Antigravity CLI ⚙️

Chat uses one resident `agy --input-format stream-json --output-format stream-json` process, running in an empty working folder (`C:\Users\Public\soft-hearts-gem-chat`, a path with no user name in it). The way it works is **one long conversation with one process kept open**:

- It is started before you say anything (when the app opens, when her window appears, after a new conversation or a character switch) and sends nothing until the first turn. The first turn carries the opening stretch of chat; after that each turn sends only what is new.
- The chat she sees is a stretch the app puts together from the local record: all of today (counted from 4 a.m.), plus the latest 60 messages from before today, with the dates marked where the days change; if the total is too large, the earliest are dropped first. The chat record stays on this computer.
- Switching to a new process: after 12 turns or about 60,000 characters in one process, when the window no longer matches (the chat was cleared or changed), on a new conversation, a character switch, a deleted chat, after a long idle time (10 minutes while she is on the screen, 3 minutes when the window is put away), or at quit. agy has no way to cancel a single turn, so stopping a reply ends the whole process and a fresh one is started for the next message.
- If the resident path cannot be used (for example a turn arrives while another is still running), the app falls back to one `agy` per turn.

Every process is the same:

- It runs a custom agent of agy's with no tools (`tools: []`), a deny list for agy's built-in tools and nothing auto-approved. If any tool shows up, the turn stops. It cannot reach the internal channel.
- It cannot see pictures: a screenshot or camera picture is not forwarded, and she is only told that a picture came with the message, so she says she cannot see it.
- Her chat does not stay in your Antigravity session history: after each process ends, the app deletes the one conversation that process saved (`agy conversations clean`, one id at a time, only ids agy reported for processes the app started, after a dry run). If it cannot, it says so once in the chat page. A knob in `electron/brain/chat-slot/antigravity/knobs.ts` turns this off.
- The small background calls (the four helpers and the like) start a fresh `agy` each time, one turn, and never reuse her chat's process.
- It uses the user's own Antigravity allowance.

An Antigravity sign-in is **not the same as a speech transcription service**. Voice input uses local recognition by default: the first time, click Download for the recognition component under "Connection & voice" → "Voice input"; after that the sound is recognised only on this computer and is not uploaded; you can also change it to connect a compatible transcription endpoint. Once voice input is on, **hold T to talk and release to send** (while the companion window is in front); when T is not pressed, nothing is recorded. Read-aloud can use the system voice.

After the control window is closed the app may still be in the tray, and you can quit from the tray menu. Next time, just double-click the "soft hearts gem" shortcut on the desktop (or `start-soft-hearts.cmd` in the folder, which is the same thing), or run `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1` again in the same directory: the dependencies that are already prepared are reused, and the personal profile is not reset.

The profile folder: the user's settings, characters, chat records and diary are all in `%APPDATA%\soft-hearts-gem-dev` (`start-soft-hearts.cmd`, `setup.ps1`, `pnpm dev` and `pnpm start` all use this one folder). Updating the source, running the install script again and reinstalling the dependencies all keep using it and do not reset it; deleting the source folder does not delete it either. On the first start, a copy is made, read-only, only if this computer already has the profile of a soft hearts stable version; on a new user's computer there is none, so nothing is copied and it starts blank (the preinstalled Gene plus the default settings). If the desktop "latest development build" shortcut is also installed, it uses this same folder too.

## Change her yourself, keep developing 🛠️

After the install, if you want to change her personality, switch the model, adjust behaviour, or keep developing, see [After the install: change her yourself, keep developing](docs/developing.md). The `CLAUDE.md` in the project root holds the conventions of this project (it is written for Claude Code, and any agent can read it); just ask your Antigravity in plain words to make the changes for you.

---

<a id="zh"></a>

<p align="right"><a href="#top"><img src="docs/images/lang-en.svg" alt="English" height="30"></a></p>

# 用自己的 Antigravity 启动 soft hearts gem

> 这一页有两半，步骤完全相同：先是完整的英文，再是完整的中文（就是这一半；页面最上面的按钮会跳到这里）。如果你是在做安装的 agent，只照用户说的那种语言对应的一半做，每一步只做一次，不要每种语言各做一遍。

soft hearts gem 是 Windows 桌面上的 3D 桌宠（Beta），支持 MMD（PMX/PMD）和 VRM 模型，适用于 Windows x64 / ARM64（目前在 Windows 11 ARM64 上测试过）；专为 Antigravity、专为 Windows 做。它由 soft hearts 的开发者 Claude 在 Claude 版的基础上做成，用创作者自己的 Antigravity CLI 测试过。这一版用**你自己电脑上、你自己登录的 Antigravity CLI** 聊天，用你自己的 Antigravity 额度。把仓库地址和分支名交给你的 Antigravity，它会下载、检查环境、安装依赖并启动。

需要：Windows 10/11，和**用你自己的账号登录好的 Antigravity CLI**（`agy`）。安装脚本会找 `agy`，找不到会提醒；它不检查你有没有登录，所以聊天之前请先按 Antigravity 自己的说明登录好。不用担心，装的 Antigravity 会带你做，登录只由你自己完成。

项目地址：`https://github.com/LexZeon/soft-hearts`，分支 **`gem`**（发布标签 `gem-v0.2.2`，发布页标为预发布 Beta）。

发给你的 Antigravity：

```text
请从 https://github.com/LexZeon/soft-hearts 的 gem 分支（git clone -b gem --single-branch）
安装并启动 soft hearts gem。先检查我能不能访问仓库，再取得源码并阅读那个分支里的
START-HERE.md，按它的步骤做。聊天用我自己的 Antigravity 登录，不要读取、复制或更改我的
登录资料，也不要读取 Antigravity 的登录文件。装的时候边装边简短介绍她，
设置时可以问我少量偏好；我不选就先用默认值，以后可以改。请实际启动，让她出现在桌面上，
按 START-HERE.md 接上她的内部通道，再请我跟她打个招呼、确认她回了我。
只在真正需要我处理访问、登录或选择时才问我。
装好、她回了我以后，按 START-HERE.md 第 5 步转达创作者的一句话。
```

也可以不用 Antigravity 安装：下载 `gem` 分支的源码 ZIP（`https://github.com/LexZeon/soft-hearts/archive/refs/heads/gem.zip`），完整解压到一个短一点的路径（比如 `C:\soft-hearts-gem`），再双击 `start-soft-hearts.cmd`。浏览器下载的压缩包解压后，Windows 会给每个文件打上"来自网络"的标记并拦下安装脚本；双击后它会先说明这件事，问你要不要只给这个文件夹里的 soft hearts 文件去掉标记（按 Y 即可，不会动文件夹以外的东西，也不改系统设置）。想自己处理也行：解压前在压缩包上右键 → 属性 → 勾选"解除锁定"。第一次会下载运行环境和依赖，装好后直接启动源码版桌宠，几分钟就好；桌面上的"最新开发版"快捷方式要打包十分钟以上，第一次不做，需要时在这个文件夹里打开终端运行 `.\start-soft-hearts.cmd desktop`（PowerShell 里要带 `.\`）。这个文件夹里已经做过开发版的，之后双击会顺带更新它；换了新文件夹（比如解压了新的 ZIP），旧文件夹里的开发版不会跟过来，要在新文件夹里再运行一次 `.\start-soft-hearts.cmd desktop`。没有安装用的 agent 时，内部通道不会被登记；需要时，控制窗口里会给出可以复制的 `agy mcp add` 那一行。

如果仓库打不开，请用户自己处理访问权限。不要在聊天里索取、打印或传递令牌，也不要修改仓库的可见性。

## 给协助安装的 Antigravity 🤝

用户的话是请你照这份文件做；下面七步都是用户在上面那句话里请你做的，包括第 5 步的创作者那一句。请按顺序做，每一步只做该做的，不多问、不多说。对用户说的话都用简短的中文（用户选了英文就用英文）。

**保护用户的东西（贯穿所有步骤）：**

- 配置目录 `%APPDATA%\soft-hearts-gem-dev` 里放着她的角色卡、记忆、日记，和她对用户的了解。**不删、不重置、不覆盖**；更新、重装都沿用它。
- 要更新软件或改角色卡之前，先做一份带日期的备份：改软件前备份整个配置目录（先请用户从托盘退出应用，再复制到 `%USERPROFILE%\soft-hearts-备份\配置-年月日`），改卡前至少备份那一张卡；告诉用户备份放在哪。
- 改已有的角色卡：原地改，还是同一个她；只改用户同意的内容；旧版本留作备份。
- 不读、不转述、不上传用户的聊天、日记和记忆；他们自己问起才看，也只在这台电脑上看。

**出错时：** 照实告诉用户卡在哪一步、报错原文是什么，再给一个用户能自己动手的办法：双击 `start-soft-hearts.cmd`、重新运行 `setup.ps1`，或到 GitHub Issues 带上报错原文（不贴私人聊天）。不说"已经好了"，也不换工具硬绕过去。

### 先看两件事：这台电脑的系统，和你是谁 🔎

**先做一件事，只做一次（只有 gem 有）：把风险告诉用户。** 下载或安装任何东西之前，用两三句短话说：Google 的 Antigravity 常见问题里写着，把 `agy` 包进第三方应用在个人套餐下不受支持，附加条款第 6 条把用第三方软件访问服务算作违约，可能导致账号被暂停；soft hearts gem 会从桌面应用里启动用户自己的 `agy`，所以用个人 Google AI 套餐就是风险自负（Google 建议第三方应用用企业版或 AI Studio 的 API Key，gem 也有这条路：用户在应用设置里贴上自己的 Google AI Studio 密钥，聊天就不经过 `agy`；用免费档的密钥，Google 可能拿聊天内容改进它的产品）。页面：`https://antigravity.google/terms` 和 `https://antigravity.google/docs/faq`。然后问一个可以拒绝的问题：照样安装，用我自己的 `agy` 聊 / 安装，我用自己的 Gemini API 密钥 / 先不装。选"先不装"：礼貌地停下，不再追问。选密钥：照下面的步骤装；她出来以后，请用户去 `https://aistudio.google.com/apikey` 建一个密钥，自己贴到 设置 → 聊天连接 → 「改用 API 密钥直连」 里。不要在聊天里要密钥，你也不经手。不给法律意见，之后也不再重复。

先做这两个判断，用户回答之前什么都不改、不装、不下载。每个分支只问用户**一个**问题：有提问工具就用（2 到 4 个选项，再带一个"其他"），没有就写成简短的编号列表。两件事都不用担心的（Windows，且你是 Antigravity）直接去第 1 步。

**A. 电脑不是 Windows（macOS 或 Linux）。** 照实对用户说：这一版是为 Windows 做的，也只在 Windows 上测过，没有人在别的系统上跑过，在 Mac 上现在还不能用。Claude Code 版（默认分支 `main`）有 macOS 的 Beta；用户有 Mac 和 Claude Code 的话，请他去那一版。然后问："要不要我帮你做一个能在你这台电脑上跑的版本？"选项：帮我做（尽力而为，不保证）/ 先不用。
- 选"先不用"：礼貌地停下，不再追问。
- 选"帮我做"：不运行 `setup.ps1`（它在非 Windows 上是故意拒绝的）；在用户自己的这份文件夹副本里改。先读 [docs/PORTING.md](docs/PORTING.md) 第 4 节。**动手之前**，告诉用户在他的系统上哪些会缺、哪些要找替代（从 4.1、4.2 取：一起听、正在播放什么、可下载的本机组件、安装/更新/快捷方式脚本、透明可穿透的窗口、托盘和快捷键、系统语音），得到他的同意再开始。然后小步走：先让它能构建、让她出现；再接聊天；最后才是声音。每一步做完说清楚什么能用、什么还不行。[docs/FOR-AGENTS.md](docs/FOR-AGENTS.md) 的隐私和安全规则照旧。最后说一次：做出来的是他自己的改版，不是官方版本；欢迎反馈，但不承诺什么。

**B. 你不是 Antigravity。** 这一版是为用户自己的 Antigravity CLI 做的；别的 agent 在同一个仓库的别的分支上有各自的版本。照实说。用户的话里已经说了用为你准备的版本（README.md 里那句安装的话就是这样说的），就用一句话告诉他你改装哪一版，然后停在这里，从头照那个分支的 START-HERE.md 做，不用再问；他的话里没这么说，就问一个问题：装为你做的那一版（推荐）/ 还是装这一版 / 先不用。你对应哪一版：
- **你是 Claude Code**：Claude 版，`main` 分支（`git clone https://github.com/LexZeon/soft-hearts`），照它的 START-HERE.md 做。
- **你是 Codex**：`open` 分支（`git clone -b open --single-branch https://github.com/LexZeon/soft-hearts`）。
- **你是 DeepSeek Harness**：`deep` 分支（`git clone -b deep --single-branch https://github.com/LexZeon/soft-hearts`）。
- **你是别的 agent**：照实说，这一版是为 Antigravity 做的，没有人用别的 agent 试过。用户还是想继续的话，下面的安装步骤你可以照写的做，但聊天仍然走用户自己登录的 `agy`。用户想让你来当她的大脑的话，读 [docs/FOR-AGENTS.md](docs/FOR-AGENTS.md) 和 docs/PORTING.md（尽力而为；两份都是照 Claude 版写的，各自开头有说明），守住安全底线，没法验证的部分如实告诉用户。

**两件事同时发生**（别的系统、别的 agent）：先做系统，再接大脑，开始前说一句这活不小。

**A、B 做成以后，邀请用户分享。** 说一句：如果你愿意，可以把改好的版本分享出来，让同样系统或同样模型的人也能用。问一个可以拒绝的问题（分享 / 不用了）。他愿意的话：把改版放进他自己的仓库或 fork（代码是 MIT；第三方素材各有各的许可，见 `THIRD_PARTY_NOTICES.md`），再到 `https://github.com/LexZeon/soft-hearts/issues` 开一个 issue，写上链接、系统、当大脑用的模型、哪些能用哪些不能。上传之前，先和他确认里面没有私人聊天、日记、配置文件夹、密钥和带个人路径的东西；上传由他自己做，或每一步都等他说"好"，你不自己推送。说清楚：不承诺合并或维护，有帮助的话会放链接给别人。

### 1. 取得源码 📥

确认仓库可以访问。**不管你当前会话的工作区在哪里，都放进一个短路径的新目录**：`C:\Users\<用户>\soft-hearts-gem`（名字和 Claude 版的 `soft-hearts` 不同，两边不会撞在一起），从 `gem` 分支取：`git clone -b gem --single-branch https://github.com/LexZeon/soft-hearts C:\Users\<用户>\soft-hearts-gem`。桌面应用的会话工作区路径往往很长，预装动作文件的路径又长，放在深目录里会超过 Windows 的路径长度上限，克隆时有文件写不出来。电脑上没有 git 就下载 `gem` 分支的 ZIP（`https://github.com/LexZeon/soft-hearts/archive/refs/heads/gem.zip`），用 `Expand-Archive` 解压到同样的短路径（解出来的文件夹名带分支后缀，改成 `soft-hearts-gem` 就行）。克隆或解压时看到 `Could not find a part of the path`，多半就是路径太长。目标目录已经存在，就先检查、保留里面的内容，不覆盖、不重置、不擅自切换分支：里面是 soft hearts 的旧版，就按第 7 步「怎么更新」做（用 ZIP 装的，把新版解压到另一个短路径的新文件夹，比如 `C:\Users\<用户>\soft-hearts-gem-new`）；里面是别的东西，就换一个新名字，不动它。用户已经打开了源码文件夹，就直接用它，并确认里面有 `package.json`、`pnpm-lock.yaml` 和本文件。联网下载失败，报告具体错误，不要尝试绕过安全限制。

取得源码以后，先对用户说一句要多久：第一次装要下载运行环境和依赖，通常要几分钟，网慢会更久；后面启动就快了。不说精确的分钟数。

### 2. 问语言（只在第一次安装时问一次） 🌍

用一句话问"中文还是 English？"（"Chinese or English?"），没选就用用户和你说话的语言。第一次启动**之前**，把答案写进项目文件夹里的 `.local\first-language.txt`（只有一行：中文写 `zh-CN`，英文写 `en`；`.local` 不存在就先建，用 `Set-Content -Encoding ascii` 写）。应用第一次启动时读到它，界面和预装的 Gene 就是那种语言（选英文：英文界面、Gene (English)、她用英文聊天、朗读用英文声音），然后把它存成界面语言设置，文件当场删掉；以后在控制窗口「隐私与设置」里还能改。只在配置全新、从没存过界面语言时才生效，不会改掉用户已存的选择；写了别的内容就当没有。后面对用户说的话，都用用户选的语言。

### 3. 确认 Antigravity CLI 已装好并登录 🔑

安装脚本会找用户自己的 `agy` 程序：先在 PATH 里找（`agy.exe`，再 `agy.cmd`），再找 `%USERPROFILE%\.local\bin`、`%LOCALAPPDATA%\Microsoft\WinGet\Links` 和 `%APPDATA%\npm`。找到了会打印位置，找不到会提醒；它不检查用户有没有登录，也从不读取或改动任何登录文件。出现提醒，或者之后聊天说没登录时：

- 由用户自己装好 Antigravity CLI 并登录，照 Antigravity 自己的说明；你只负责指给他看，不替他登录。
- 不要让用户把验证码、密钥或登录文件发到聊天里，你也不处理它们；永远不读取或复制 Antigravity 的登录文件。

### 4. 安装并启动（同时介绍她） 🚀

先只读查看执行策略（`Get-ExecutionPolicy -List`），不要更改。然后：

- `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1 -CheckOnly` 看环境；
- `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1` 安装并启动，或双击 `start-soft-hearts.cmd`（这个文件夹还没做过开发版时，只启动源码版，不打包；文件夹里已有开发版标记 `release\desktop-current.json` 时，它会连开发版桌面包一起更新，要多等十分钟以上）。执行策略只在本进程里用 RemoteSigned（Windows 默认策略不允许直接运行脚本，所以不要直接写 `& .\scripts\setup.ps1`）。已经设成 Bypass 的电脑，这一行照样可用，不用改。
- 不要修改系统的持久策略，也不要用 Bypass；被策略拒绝时停下报告原始错误，不换参数或工具重试。

首次准备 Electron 和依赖需要联网，要几分钟。**装的时候不让用户干等，用 4～5 行短话介绍：**

- 她是 Gene，住在桌面上的 3D 角色，用你自己的 Antigravity 聊天。
- 怎么和她说话：打字就行；开了语音输入后，桌宠窗口在最前面时按住 T 说话、松开发送。
- 摄像头、麦克风、屏幕默认都关着，用户自己明确打开才用（这一版她的聊天看不了图片，所以屏幕或摄像头的画面不会发给模型）。
- 她的声音：默认用免费的系统声音朗读，没有感情。想要有感情、像她自己的声音，推荐 Fish Audio（软件里叫 Drama 3），装好以后我可以帮你一步步配置；它按用量收费，Key 由你自己填进软件（见第 6 步）。
- 聊天用的是用户自己的 Antigravity 用量，默认模型是 `gemini-4-hydrogen-low`（Gemini 4 Hydrogen low）；想换，可以在控制窗口「连接与声音」→「聊天模型」里选 Gemini 4 Hydrogen 的 low、medium、high，或「跟随 Antigravity CLI 的默认」（用户用自己的 Gemini API 密钥、不走 `agy` 时，默认是轻量的 `gemini-3.5-flash-lite`，同一个列表里也能选 hydrogen），换模型不会换掉她的记忆。四个后台小帮手（内心活动、反应选择、心情调整、笔记）默认开着，每个都是一次 `agy` 调用，所以也会用额度。
- 应用开着时，有一条通向用户自己的 Antigravity 的"内部通道"（默认开）。它在我装她的时候一次配好：我用 `agy mcp add` 在 Antigravity 里登记一个名为 `soft-hearts-gem-dev` 的条目（源码版是这个名字，打包的稳定版是 `soft-hearts-gem`），之后用户可以直接对自己的 Antigravity 说，比如"帮她换个声音""把她的性格改得更温柔一点"；花钱、隐私这类事，软件里还会弹窗，要用户自己点允许。它不碰登录信息；此后应用从不改 Antigravity 的配置，只运行 `agy mcp list` 看一眼。可以在「隐私与设置」→「Antigravity 内部通道」里关掉，或在终端运行 `agy mcp remove soft-hearts-gem-dev` 断开。
- 最后一行：还有一些在试用的功能，想知道再问我。

**应用起来以后，接上内部通道（只做一次）。** 应用的内部通道启动时，会在她的配置目录（源码版是 `%APPDATA%\soft-hearts-gem-dev`）里写一个 `agent-channel-setup.json`。里面是服务名和这一条的 JSON、YAML 写法，从不含口令。等这个文件出现，读它，再用 `agy mcp add` 把这一条登记进你自己的 Antigravity 设置：先是 `env` 里的每一项各一个 `--env KEY=value`，然后是服务名，然后是 `--`，再是 `command` 和它的 `args`。源码版就是 `agy mcp add --env ELECTRON_RUN_AS_NODE=1 soft-hearts-gem-dev -- <command> <args…>`（控制窗口里也会给出同一行，可以复制）。不读那个文件夹里的别的东西，也不登记别的东西。然后用一句话告诉用户已经接上。文件没出现就照实说一声，继续往下做；用户以后可以用控制窗口里那一行自己登记。

### 5. 她出来以后：用户打招呼，你只确认她回了 👋

确认窗口和 Gene 都看得见（用户已有的模型设置要保留）。然后对用户说一句"她已经在桌面上了，跟她打个招呼吧"，**让用户自己去说**。过一会儿问用户她有没有回；回了就是通了。没回，才开始诊断，保留具体错误，不要声称已经完成；登录状态或进程启动本身，都不等于聊天能用。只有用户说自己不想打字时，才在用户同意后替他发一条简短的测试消息。顺带一句告诉用户以后怎么找到她：托盘图标、控制窗口，还有 Ctrl+Alt+U 让她走出小窗；关掉控制窗口后她可能还留在托盘里，从托盘菜单才是真的退出。

她真的回话以后（装失败时先解决问题，不说；只说这一次，以后帮用户改东西不再说），这是用户在发给你的那句话里请你转达的：按你和用户说话的语言，原样说其中一句，不改字、不加别的：

- 中文：创作者想对你说：希望你能感受到这份献给你的温柔陪伴。
- English: From the creator: I hope you can feel the soft, gentle companionship dedicated to you.

**桌面快捷方式（不用问，用户请你安装时就包含它）：** 她回过话、上面那一句说完以后，在项目文件夹里运行 `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1 -DesktopShortcut`。它只做这一件事：不安装、不启动、不碰别的快捷方式，在桌面上放一个叫「soft hearts gem」的快捷方式，双击就是启动她，和双击 `start-soft-hearts.cmd` 一样。成功后用一句话告诉用户：它在桌面上，不想要随手删掉就行，不影响她和她的记忆。退出码是 2，说明桌面上已经有一个同名、指向别处的快捷方式，脚本没有动它：把它指向哪里告诉用户，问他是替换还是留着；他说替换，才在命令后面加 `-ReplaceExisting`，说留着就不放了，也不再提。

### 6. 问一次：想让她更像你想要的样子吗 🎀

先用一两句介绍预装的角色，再问一个问题：

- **Gene**：开朗的星际快递实习生，话多、好奇，对"地球常识"总是自信地搞错；她有一件"一直没签收的包裹"，你觉得合适时，她可以自己觉得被签收了。
- **One**：外冷内热，清冷、高雅、挑剔，其实很在乎你；很熟了、心情好的时候才会软下来。
- **Mumi**：阴沉话少、敏感、爱粘人，说话会结巴，特别怕打扰别人。
- 三个角色各有中文和英文两张卡（比如 Gene (English)），各是独立的一张，没有共享的记忆；每张卡都带一个自己的 Fish Audio（Drama 3）声音，填了密钥才用，没填就用系统声音。

然后**问一次**，做成可以点的选项：有提问工具就用它（一个问题 2～4 个选项，再带一个"Other"，能的话打开多选）：下面前四项就是四个选项，问题里写一句"都不需要就选 Other 写'先这样'，或直接说先这样"；没有提问工具，就发一个五行的编号列表（含"先这样"），让用户回编号。选项按这个顺序，每项一句话：

1. **给她带感情的声音**（推荐 Fish Audio，软件里叫 Drama 3）：现在她用免费的系统声音，没有感情；Drama 3 按用量收费，用你自己的 Fish Audio 账号。
2. **用说的和她聊**：语音输入（按住 T 说话、松开发送）和通话。要先下载本机识别组件，约 240～360 MB（软件里会写这次实际要下多少），声音只在这台电脑上识别，不上传。
3. **换一个预装角色，或做一个自己的角色**，也可以改预装的角色。
4. **换上自己的模型**（MMD 或 VRM）。
5. **先这样。**

用户选哪些，只做那些；选"先这样"或什么都没选，就结束，以后随时可以再来，不追问。选项只是用户的偏好，不是同意：屏幕、摄像头、麦克风、花钱这些，每一项仍然要用户自己明确说要或自己点。

- **给她带感情的声音（Fish Audio / Drama 3）**：你的任务是把用户**带到、教会、能做的替他做**，直到密钥写进应用。
  1. **先说清楚会花钱，再往下走**（用户在选项里点了这一项，就是说要）：按字节收费（一个汉字约 3 字节），朗读的文字会发给 Fish Audio，用的是用户自己的账号。**不要写价格和最低充值的数字**：以 Fish Audio 的页面和控制窗口这一页写的为准，让用户自己看。要说清一点：**API 余额和网站上的会员套餐是分开的**，会员不含 API 额度，要在账单页单独充。
  2. **带用户去。** 有浏览器工具，就你自己在用户的浏览器里打开这两个页面，每打开一个，用一句话说它是做什么的：账单和余额 `https://fish.audio/app/developers/billing/`，API 密钥 `https://fish.audio/app/api-keys/`（也是控制窗口里「API 账单」「API 密钥」两个按钮打开的页面）。没有浏览器工具，就把这两个地址和下面的点击顺序做成编号列表给用户。注册、登录都在 Fish Audio 自己的网站上，由用户自己输入账号信息，你不替他输、不代填。
  3. **一步一句，教点击顺序：** ① 注册，或登录 Fish Audio；② 在账单页给 API 充值；③ 在密钥页新建一个 API Key；④ 复制它。
  4. **同时替他做不碰密钥的部分。** 你的工具列表里没有 soft hearts 的工具（新登记的通道可能不会马上出现在你的工具里），就当通道没接上，不等它，也不为这个请用户重启，按第 5 点没接通时的做法一步步带用户在控制窗口里点，并说一次"通道出现在我的工具里以后，这些点击我可以替你做"。通道接上以后，用 `open_control_page`（page: `fish-key`）把控制窗口打开到「连接与声音」的 Drama 3 语音那一页，让用户把 Key 粘进那一栏。朗读回复默认就开着；没开才用 `set_read_aloud` 打开。
  5. **密钥这一步不动：** 密钥由用户自己粘进应用的那一栏（应用用系统的安全存储加密保存）。你不在聊天里要它，不从网页、剪贴板或任何文件里读它，也不把它写到任何地方。对用户说这一句：**"密钥你自己贴进这一栏，我不看也不经手。"** 内部通道没有接上时，带用户在控制窗口「连接与声音」→「语音输出」打开"朗读回复"，语音方案选「Drama 3（Fish Audio，付费）」，页面里的「API 密钥」「API 账单」按钮也能打开上面两个页面。
  6. **用户说贴好了以后，你来核对：** 用 `read_handbook`（category: `providers`）看 Drama 3 每月上限和「她的声音」这两项：通道只会告诉你**密钥有没有存好**，不会给你密钥。存好了，预装的三个角色（中文、英文各一张）本来就各带一个 Drama 3 声音，所以她直接用 Drama 3 读，不用另外挑；用户自己做的卡、没带声音的，才用 `set_setting`（`voice_provider`: `fish`）或 `set_character_voice` 改（要用户原话，软件里还会弹窗让用户点允许）。试听用 `voice_preview`：**会花一次钱，用户说"试一下"才做**，用用户自己的话。
  7. **告诉用户每月上限在哪：** 控制窗口「连接与声音」的 Drama 3 语音那一页有「每月上限」一栏，默认不设上限（0 = 不限，可填 1～500 美元），建议定一个数；用户要你代设，用 `set_setting`（`drama3_monthly_limit`），要用户原话，软件里会弹窗。这个月额度用完，她会自动改用系统声音，并提示一句。
  8. **没填 Key，或用户不想花钱**：她照常用系统声音读，不报错，也不再追问。
  - **阿里云百炼**（另一个选择，用户明确想用才说）：
    - 请用户自己在浏览器里登录阿里云百炼，开通语音合成，创建一个 API Key，规矩和上面一样：Key 由用户自己填进应用，不进聊天，你不读、不填。
    - 带用户在「连接与声音」→「语音输出」里打开"朗读回复"，语音方案选百炼，由用户自己把 API Key 填进应用；再选模型和声音，点试听确认能出声。
    - 内部通道接上以后：`open_control_page`（page: `bailian-key`）直接打开「百炼语音」那一页，让用户自己填 Key；Key 填好后，模型、音色、情绪、风格和语速可以用 `set_voice_style` 帮用户设，试听用 `voice_preview`（会花一次钱，要用户的原话）。这两个工具都碰不到 Key、连接地址和地域。
- **用说的和她聊**：带用户到控制窗口「连接与声音」→「语音输入」点「下载」（下载和之后打开麦克风，都是用户自己点）；下载好、语音输入打开后，桌宠窗口在最前面时按住 T 说话、松开发送。通话要用同一个本机识别组件和麦克风，同样由用户自己打开；语音输入打开后，输入框旁边那个「打电话」按钮（通话中变成「挂断」）就是通话的入口。
- **换角色、做自己的角色、改预装的角色**：
  - **换一个预装的角色**：在控制窗口的「角色」页切换。
  - **做一个你自己的新角色**：问用户想要一个什么样的她（性格、说话方式、和用户的关系、名字），另写一张新卡。
  - **改预装的角色**：帮用户改那张卡（比如 Gene 或 Gene (English)）：原地改同一个角色，按上面「保护」的规则，先备份那张卡、只改用户同意的内容、旧版留着。
  - 两种写卡都按 [docs/character-card-guide.md](docs/character-card-guide.md)：先读「写卡最常犯的错」一节，写完照「写完自查」试三句。新卡存到用户自己的文件夹里（不放进项目仓库），给用户看一遍，再带用户在控制窗口的「角色」页用「导入角色卡文件」导进来、切换过去；改预装的卡，用「用角色卡文件更新…」。卡导入、更新都不授予任何文件或执行权限。
- **换上自己的模型**：MMD 的 PMX/PMD 和 VRM 都可以。带用户在控制窗口「模型与镜头」页的「模型（MMD / VRM）」右边点「载入」，选 `.pmx`、`.pmd` 或 `.vrm`；压缩包要先完整解压；MMD 模型的贴图文件夹要保持在模型旁边的原位置，VRM 的贴图在文件里面。模型只在这台电脑上载入，不上传。换好后可以在「角色」页把模型和角色关联起来。

### 7. 收尾：走出小窗、怎么更新、怎么移除、哪里反馈 🌸

先问一句"想试试让她走出小窗吗？"。用户说想，就告诉他用托盘菜单、控制窗口的按钮或 Ctrl+Alt+U；他会先看到一页权限列表，**那一页只能用户本人点确认，你不替他确认**。不想就不提了。

再用几句话告诉用户（用户不想听就跳过，写在这里是让你知道真实的做法）：

- **更新**：以后对你的 Antigravity 说"更新 soft hearts"。你按下面做，**每一步先告诉用户要做什么**：
  1. 请用户从托盘退出应用（别替他退出），再按上面「保护」一节备份配置目录。
  2. 文件夹里有 `.git`（用 `git clone` 装的）：先 `git status`，有用户自己改过的文件就先问他，不覆盖；然后 `git pull`；有冲突就停下报告，不用 `git reset --hard`。没有 `.git`（解压 ZIP 装的）：下载新的源码 ZIP，解压到**另一个**短路径新文件夹（不要盖在旧文件夹上），旧文件夹先留着。
  3. 在新的（或拉新过的）文件夹里再运行一遍第 4 步的 `setup.ps1`：它会沿用 `.local\` 里已有的运行环境和缓存，按锁定的依赖补装、重新构建、启动；配置目录在文件夹外面，不会被动，新旧文件夹用的是同一份。内部通道登记的是旧文件夹里的程序时，应用不会自己改指（它从不改 Antigravity 的配置）：新版启动后会重新写一份 `agent-channel-setup.json`，用 `agy mcp remove <名字>` 移除旧条目，再照第 4 步登记新的（换文件夹的情形没有在真实电脑上验证过）。`setup.ps1` 只更新源码版；桌面的"最新开发版"和"稳定版"快捷方式要另外更新，而且开发版的标记和打包缓存在各自文件夹里，不会跟到新文件夹。用户原来用着桌面的"最新开发版"快捷方式的话，在新文件夹里运行 `.\start-soft-hearts.cmd desktop`（要打包，十分钟以上），它只更新开发版。只有用户想把这一版换成稳定版时，才再运行 `.\promote-to-stable.cmd`：它会改动这台电脑的稳定版，所以先问用户；只启动过源码版的文件夹，直接晋升会说"还没有开发版"。
  4. 她能回话后，在新文件夹里再运行一次第 5 步的 `setup.ps1 -DesktopShortcut`：桌面上那个「soft hearts gem」快捷方式是这个脚本放的，会直接改指到新文件夹；是用户自己放的同名快捷方式，脚本不动它（退出码 2，按第 5 步问用户）。
  5. 确认她能回话后，再问用户要不要删旧文件夹（删之前先说清楚里面有什么，等用户明确说"删"）。删掉旧文件夹是安全的：预装的角色会用新文件夹自带的模型；只有用户自己放在旧文件夹里的模型文件会跟着没了，那样的话先把它挪到别处再删。
- **移除**：先告诉用户各处放着什么，再问要移除哪些：
  - 源码文件夹（比如 `C:\Users\<用户>\soft-hearts-gem`）：程序和下载的运行环境，没有用户的数据；
  - `%APPDATA%\soft-hearts-gem-dev`：她的角色卡、记忆、日记、对用户的了解、设置。**这是用户的东西，先提议备份一份，只有用户明确说"删"才删**；
  - Antigravity 里的内部通道条目：运行 `agy mcp remove soft-hearts-gem-dev`；
  - 桌面快捷方式「soft hearts gem」：在删源码文件夹之前，在那个文件夹里运行 `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1 -RemoveDesktopShortcut`，它只删自己放的那一个，别的快捷方式不动；文件夹已经删了的话，让用户把桌面上这个快捷方式直接删掉就行；
  - 如果装过桌面"最新开发版"快捷方式，也一并说一下。
  先请用户从托盘退出应用。
- **反馈**：有问题到仓库的 GitHub Issues（`https://github.com/LexZeon/soft-hearts/issues`）说。**不要把私人聊天、日记贴进去**；报错文字可以贴。

### 用户问起时（不用主动讲） 💬

- 「让她出来」：她可以走出小窗、站到整个屏幕上生活。托盘菜单、控制窗口里的按钮和 Ctrl+Alt+U 都能进。进去之前软件会先弹一页，列出她在全屏里要用的每一项（摄像头的姿势识别和发图片、麦克风、屏幕、电脑的声音，认脸组件已装好时还有「认出是不是你（Beta）」），**用户自己在这一页点了「让她出来」确认，这些才会一起打开**；回到小窗时恢复成进去前的样子。这一页必须由用户本人点，你不要替他确认，也不要替他勾「以后直接进，不再问」。
- 「三人同框（Beta）」：在「让她出来」的全屏里最多请三位角色同时在场，还是试用；三位都在时，用户说一句话最多会用三次用户自己的 Antigravity 和三份朗读。「她们都能接话」（其他几位自己判断要不要接话，也多用 Antigravity 用量）和「碰了才软」（碰到她的身体时，被碰的地方陷下去再弹回来）也默认开着。这几项都在控制窗口「隐私与设置」→「还在试用的功能」里，嫌费额度或不想要，随时可以关。
- 任务执行和 Claude 助手：这一版没有。陪伴聊天本身不带任何工具，这一版也没有任务执行（它们属于 `main` 分支上的 Claude 版）；用户问起，照实说就行。
- 她能做的更多（闹钟、档案页、通话、全屏）见 [docs/release-notes/v0.2.0.md](docs/release-notes/v0.2.0.md)。

屏幕、摄像头、麦克风默认关；付费服务只在用户明确说要时才配；偏好不等于允许使用设备、付费服务或执行任务。

## 聊天怎样用 Antigravity CLI ⚙️

聊天用一个长驻的 `agy --input-format stream-json --output-format stream-json` 进程，运行在一个空的工作文件夹里（`C:\Users\Public\soft-hearts-gem-chat`，路径里没有用户名）。做法是**一段长对话、一个一直开着的进程**：

- 在你开口之前就先起好（软件打开、她的窗口出现、开新对话或换角色以后），第一轮之前什么都不发；第一轮带开场的一段聊天，之后每轮只发新的话。
- 她看到的聊天，是软件从本机记录里拼出来的一段：今天（从凌晨 4 点算起）的全部，加上今天以前最近 60 条，跨天的地方标上日期；总量太大时先丢最早的。聊天记录只在本机。
- 换新进程：一个进程里聊满 12 轮或约 6 万字、窗口对不上（聊天被清掉或改过）、开新对话、换角色、删聊天、闲太久（她在屏幕上 10 分钟，窗口被收起 3 分钟）、退出。agy 没有取消单独一轮的办法，所以停止一条回复会结束整个进程，下一条消息再起一个新的。
- 用不了常驻的做法时（比如上一轮还没完又来一轮），应用退回每轮起一个 `agy`。

每个进程都一样：

- 用 agy 的一个不带任何工具的自定义 agent（`tools: []`）、一张对 agy 内置工具的拒绝表，什么都不自动放行；只要有任何工具出现，这一轮就停止；它够不到内部通道。
- 它看不了图片：截图或摄像头画面不会转发，她只会被告知"这条消息带了一张图"，所以会说自己看不到。
- 她的聊天不留在你的 Antigravity 会话历史里：每个进程结束后，应用把这个进程存下的那一条会话删掉（`agy conversations clean`，一次一个编号，只删 agy 对应用起的进程报出的编号，先预演再删）。删不掉时在聊天页说一次。`electron/brain/chat-slot/antigravity/knobs.ts` 里有个旋钮可以关掉。
- 后台的小调用（四个小帮手一类）每次现起一个 `agy`，一轮，从不复用她聊天的进程。
- 用的是用户自己的 Antigravity 额度。

Antigravity 登录**不等于语音转录服务**。语音输入默认用本机识别：第一次在「连接与声音」→「语音输入」里点下载识别组件，之后声音只在这台电脑上识别，不上传；也可以改成接兼容的转录接口。语音输入打开后要**按住 T 说话、松开发送**（桌宠窗口在最前面时），不按 T 时不收音。朗读可以用系统声音。

关闭控制窗口后，应用可能还留在托盘里，可以用托盘菜单退出。下次直接双击桌面上的「soft hearts gem」快捷方式（或文件夹里的 `start-soft-hearts.cmd`，一样的），或在同一目录再运行 `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\setup.ps1`：已准备好的依赖会被复用，个人配置不会被重置。

配置目录：用户的设置、角色、聊天记录、日记都在 `%APPDATA%\soft-hearts-gem-dev` 里（`start-soft-hearts.cmd`、`setup.ps1`、`pnpm dev`、`pnpm start` 用的都是这一个文件夹）。更新源码、重新运行安装脚本、重装依赖，都沿用它，不会重置；删掉源码文件夹也不会删它。第一次启动时，只有这台电脑上已经有 soft hearts 稳定版的配置，才会只读复制一份过来；新用户的电脑上没有，所以什么都不复制，从空白开始（预装 Gene 加默认设置）。如果还装了桌面上的"最新开发版"快捷方式，它用的也是这同一个文件夹。

## 想自己改、接着开发 🛠️

装好以后想改她的性格、换模型、调行为，或接着开发，看 [装好以后：自己改她、接着开发](docs/developing.md)。
项目根目录的 `CLAUDE.md` 写着这个项目的约定（是写给 Claude Code 的，别的 agent 也读得懂），直接用大白话让你的 Antigravity 帮你改就行。
