# system-shadow：系统语音的"影子"（主进程，I-286 第 4 步）

免费系统语音由浏览器（`speechSynthesis`）直接念，窗口拿不到声音，只知道"开始了""念到第几个字""念完了"。所以这里用**同一个系统声音、同样的语速**把同一句话在本机安静地再念一遍（影子），在主进程里过一遍元音读取器（`shared/voice/vowel-reader/`），只把数字发回窗口：元音帧、每帧的响度（I-286 第 5 步，`shadowLevels`：每 20 毫秒一个，取那一帧前后 40 毫秒的均方根）和每个词在影子里从第几毫秒开始。窗口按浏览器报的开始和词边界把它们对上她正在出的声（`src/voice/system-shadow/`）。

| 文件 | 做什么 |
|---|---|
| `host.ts` | `SystemShadowHost`：检查请求（`shared/voice/system-shadow/` 的边界）、找同名同语言的声音、同一时间只念一句（新的来了，排着的和正在念的都作废；只有一个例外：还有回复在等影子时，试听的请求直接拿不到，不抢回复的，DeepSeek I286-S5）、超时就关掉引擎、连续失败 3 次就关到重启、空闲 5 分钟关掉引擎、每个声音一个读取器（记得说话人）、最近 8 句的结果缓存 |
| `engine.ts` | 引擎。Windows：一个常驻的 PowerShell（`script.ts`）用 WinRT `Windows.Media.SpeechSynthesis`，和 Electron 里浏览器用的是同一套 OneCore 声音；macOS：`say` 写进临时文件，读完马上删（没在 Mac 上试过，只按正常语速，没有词边界）；别的系统没有 |
| `script.ts` | 那段 PowerShell 程序（只有 ASCII）：先报一行有哪些声音，然后每行一个请求（文字是 base64），回一行 base64 的 WAV 和词边界 |
| `pipe.ts` | 在工作线程里起这个子进程、按行收发，主线程不卡 |

接线：`electron/wiring/voice-shadow-wiring.ts` 注册两个通道 `systemVoiceShadow`（请求）和 `prepareSystemVoiceShadow`（她开始想回复时先把引擎起起来），两个窗口都能用。

## 守着的规矩

- **不拿别的声音顶替**：只认浏览器报的那个名字和语言一模一样的声音（Electron 45 在 Windows 上列的是 OneCore 声音，名字如 "Microsoft Huihui - Chinese (Simplified, PRC)"；System.Speech 的 "Desktop" 声音是另一个声音，不算）。在线声音、找不到的声音：没有影子，嘴照旧打节拍。
- **只有数字**：声音读完就丢，不存、不发、不记；文字只交给本机的引擎，不记日志；没有网络。
- **通道只收四样**：声音名（≤200 字）、语言标签、语速（0.1～10）、文字（≤200 字）；别的一律拒绝，不截断。没有路径、没有命令；文字走 PowerShell 的标准输入（base64），不上命令行。
- **卡住不拖累**：引擎起不来（15 秒）或一句念不完（5 秒）就关掉，下次再起；连续 3 次失败就关到重启。

## 语速和音高

浏览器在 Windows 上把 `rate` 变成 SAPI 的整数档 `trunc(10·log10(rate))`（-10～10），每档是 3^(档/10) 倍（12-08 实测：0.8 和 1 一样快，1.5 是 1.116 倍，2 是 1.39 倍）。影子用同样的换算（`engineRate`）。WinRT 最慢 0.5 倍，比 -6 档还慢的没有影子。音高不改时间（实测 1.3 倍音高每个词的时间不变），影子按正常音高念。

测试 `tests/i286-system-shadow-host.test.ts`；变异 `scripts/dev/mutations/voice.json` 的 `V-shadow-*`。记录 `docs/claude/2026-12-08-i286-lipsync-plan.md`「第 4 步：系统语音和其他念出来的」。
