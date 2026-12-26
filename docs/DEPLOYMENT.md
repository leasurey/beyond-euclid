# 部署说明（BEYOND EUCLID V1.0）

## 1. 线上地址

| 项目 | 值 |
| --- | --- |
| 站点（GitHub Pages） | <https://leasurey.github.io/beyond-euclid/> |
| 公开仓库 | <https://github.com/leasurey/beyond-euclid> |
| 部署方式 | GitHub Actions 工作流 `.github/workflows/deploy-pages.yml`（`build_type=workflow`），每次 push 到 `main` 或手动 `workflow_dispatch` 触发 |
| 构建产物 | `dist/`（Vite 静态构建，`base: './'`，纯静态、无后端、无登录） |

## 2. 工作流步骤

`.github/workflows/deploy-pages.yml`：

1. `actions/checkout@v4`；`actions/setup-node@v4`（Node 24，npm 缓存）；
2. `npm ci`；
3. `npx tsc --noEmit`（类型检查失败则中止部署）；
4. `npm test`（47 个 Vitest 单元测试，失败则中止）；
5. `npm run build`（再次 `tsc --noEmit` + `vite build` → `dist/`）；
6. `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3`（`path: dist`）；
7. `deploy` 作业：`actions/deploy-pages@v4`（`environment: github-pages`，需要 `pages: write`、`id-token: write` 权限，已在工作流中声明）。

## 3. 本次实际部署记录（2026-12-26）

1. 本地：`npm run build` 通过（TypeScript strict 无报错；产物约 690 kB JS / 22 kB CSS，gzip 约 188 kB / 5.4 kB）。
2. `gh repo create leasurey/beyond-euclid --public --source=. --remote=origin --push` 成功创建公开仓库并添加 `origin`，但本机到 `github.com` 的 git(HTTPS) 连接被重置（`api.github.com` 可访问，`github.com` 超时），`git push` 未完成。
3. 改用 GitHub REST API（同一 `gh` 登录凭据）写入内容：先经 Contents API 投放 `README.md` 建立 `main` 分支的种子提交，再用 Git Data API 上传全部 98 个受跟踪文件的 blob、建树、提交并把 `refs/heads/main` 指向该提交。两次提交：
   - `f144326` `BEYOND EUCLID V1.0 (seed README)`
   - `c38e211` `BEYOND EUCLID V1.0: genuinely computed non-Euclidean exploration world`（98 个文件）
4. `gh api -X POST repos/leasurey/beyond-euclid/pages -f build_type=workflow`：Pages 已启用，`https_enforced: true`，`html_url: https://leasurey.github.io/beyond-euclid/`。
5. 工作流运行 `51945866220`（push 触发）：`build` 成功、`deploy` 成功，状态 `completed/success`。随后补充文档与线上验证脚本（提交 `f7bd079`，同样经 API 推送，109 个文件）触发第二次运行 `51946420372`，同样 `build: success / deploy: success`；第二次部署完成后重新运行 `verify_live.mjs` 结果不变（HTTP 200、七区加载、观察面板断言全真、0 error、0 失败请求）。
6. 线上验证（`bohr/qa/verify_live.mjs`，Edge 159 无头 + ANGLE D3D11，1280×720，结果写入 `bohr/qa/live-report.json`，截图 `bohr/qa/live/*.png`）：

| 检查 | 结果 |
| --- | --- |
| `GET https://leasurey.github.io/beyond-euclid/` | HTTP 200 |
| 标题 | `BEYOND EUCLID · 非欧几何自由探索世界` |
| 入口 → 点击"进入世界" → Nexus | 正常，状态 `area: nexus` |
| 依次进入 01–06 | 全部加载成功；三角形数 246172 / 39280 / 1500 / 9726 / 2724 / 2048，drawCalls 与本地构建一致 |
| S³ 观察面板（Tab） | 曲率 `K = +1 / R² = +1`、`|x| = 1.000000`、`内角和 270.00°`、`600-cell 120 顶点 · 720 棱` 全部为真 |
| `console.error` / `pageerror` | 0 条 |
| 失败请求 / 4xx-5xx 资源 | 0 个（相对路径资源全部加载） |

## 4. 本地与其它托管

```powershell
npm ci
npm run build        # dist/
npm run preview      # http://127.0.0.1:4173
```

`dist/` 可原样部署到任意静态托管（Nginx、S3、Cloudflare Pages、Vercel、Netlify 等）。`public/.nojekyll` 已包含在产物中，避免 Pages 的 Jekyll 忽略以下划线开头的文件。无环境变量、无服务端路由要求。

## 5. 已知事项与复现说明

- **本机 git 推送与远端同步**：由于当前网络到 `github.com` 的 git 通道不可用，本地 `main`（提交 `73ce5f0`，与远端 `c38e211` 树内容相同）与远端提交 SHA 不同，本地尚无 `origin/main` 远端跟踪引用。网络恢复后执行：
  ```powershell
  git fetch origin
  git reset --soft origin/main   # 树相同，不会丢改动
  git push -u origin main
  ```
  之后可直接用普通 `git push` 触发部署（工作流不变）。后续通过 API 推送的文档/QA 更新同样以远端 `main` 为父提交。
- **Pages 缓存**：GitHub Pages 的 CDN 通常 1–3 分钟生效；本次验证在部署成功约 1 分钟后即通过。
- **未部署测试报告站**：E2E 的 HTML 报告未发布（只保留本地日志与截图于 `bohr/qa/`）；CI 只跑类型检查、单元测试与构建（Playwright 浏览器未在 CI 安装，端到端测试为本地执行，结果记录在 `docs/TESTING.md`）。
