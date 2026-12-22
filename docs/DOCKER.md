# 服务端 Docker 镜像集成

[返回首页](../README.md) · [文档中心](README.md)

默认由 Rust 服务端托管前端。服务端仓库的 Dockerfile 会构建本仓库固定提交的 dist。
前端版本独立于后端版本；服务端镜像标签使用后端版本，BUILD-INFO/OCI labels 另外记录前端版本及完整提交。

本仓库 `.github/workflows/ci.yml` 自动验证 main、dev 和常见开发分支的提交及 PR，使用 Node 24.16.0、
pnpm 11.9.0，冻结锁文件安装，执行所有工具测试、目标校验、构建并保存 dist；它不发布 GHCR 或 GitHub Release。

更新服务端镜像所包含的前端：

1. 提交前端变更，完成 CI；正式集成的前端提交先进入远端 main。跨仓库 release PR 预检可暂时固定前端 release 分支的完整提交；正式合并服务端 release PR 前，确认该提交已由普通 merge 保留在 main，或在 squash/rebase 后更新为最终 main 提交并重验。
2. 在后端仓库将 `.github/frontend-ref` 改为该前端完整 40 位 SHA，通过开发分支 PR 合入 main。
3. 后端分支 CI 构建并测试含该前端的镜像；经用户对具体组件与版本批准后发布新的服务端版本。

前端 main/dev 提交不会自动移动已发布服务端镜像，也不会自动更新后端的固定 ref。
服务端 CI 私有检出需要只读 FRONTEND_REPO_TOKEN；前端代码不能通过 VITE_*、构建参数或 dist 含有生产秘密。
本地使用相邻仓库作为 named context 时，先确认该仓库提交与 frontend-ref 相同且工作区干净。

完整流程、GitHub 设置及 Compose 见服务端仓库 [Docker 部署指南](https://docs.abdc.world/s/DOCKER/)。

本次配套版本为控制台 **0.1.25**、服务端 **0.1.31**、扫描器 **0.1.22**。PR 保留待审，tag 仅在本地准备，未触发正式发布；合并后检查与升级次序见[配套发布指南](https://docs.abdc.world/s/RELEASING/)。

## 独立托管前端

构建后将完整 `dist/` 部署到静态站点根目录。将 `/login` 和 `/asset` 分别映射到 `login.html` 和 `asset.html`，保留 `/search.html`。其余控制台路由回退到 `index.html`，`/assets/` 与 `/maps/` 直接提供文件。给 `/runtime-config.json` 设置 `Cache-Control: no-store`。

- **前端服务器转发** 保留 `dist/runtime-config.json` 中的空 `api_origin`。前端服务器转发 `/api/`、`/logout` 和 `/mail/report-images/`，按需转发 `/open-api/v1/`。保留原始 Host、Cookie、状态码及流式响应。
- **浏览器直连** 构建时设置 `FRONTEND_API_ORIGIN`，例如 `FRONTEND_API_ORIGIN=https://api.example.com pnpm build`。构建会把该地址写入 `dist/runtime-config.json` 的 `api_origin`。填写规范化的 HTTPS origin，可带非默认端口，省略 `/api` 和末尾斜杠。无效值会使构建失败。变量未设置或为空时使用仓库中 `public/runtime-config.json` 的默认空值。浏览器可以读取生成的文件，因此只填写公开地址。

管理员可从「设置 → 前端部署」下载下次启动所需的 `runtime-config.json`。直接修改独立静态站点的文件即可修正 API 地址。服务端 Web、CLI、TOML 和环境变量的管理、启动及回滚示例见[前端部署指南](https://docs.abdc.world/s/FRONTEND_DEPLOYMENT/)。

![前端部署设置中的当前模式、下次启动配置和下载入口](images/frontend-deployment.png)

### Cloudflare Pages 从 Git 构建

连接前端仓库，选择包含此功能的分支，然后填写以下构建设置。

| 设置 | 值 |
| --- | --- |
| 框架预设 | Vue |
| 构建命令 | `pnpm build`（也可保留 Vue 预设的 `npm run build`） |
| 构建输出目录 | `dist` |
| 根目录 | 直接连接前端仓库时留空 |

可在构建环境中设置 `NODE_VERSION=24.16.0` 和 `PNPM_VERSION=11.9.0`，与项目 CI 的工具版本一致。修改变量后重新构建部署，再打开前端站点的 `/runtime-config.json` 检查 `api_origin`。仓库提供的 `public/_headers` 会为该文件设置 `Cache-Control: no-store`。[Cloudflare Pages 构建配置](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [构建环境版本](https://developers.cloudflare.com/pages/configuration/build-image/)

#### 使用 Pages Functions 同源转发

1. 在 Pages 项目的「设置 → 变量和机密」为生产环境添加文本变量 `PAGES_UPSTREAM_ORIGIN=https://api.example.com`。这是 Function 访问的后端，必须提供 Pages 可访问的 HTTPS 入口并省略路径和末尾斜杠。需要预览环境访问后端时，为预览环境单独设置该变量。[Pages Functions 变量](https://developers.cloudflare.com/pages/functions/bindings/#environment-variables)
2. 删除或清空前端构建变量 `FRONTEND_API_ORIGIN`。在后端设置 `mode = "external"`，将 `api_origin` 设置为空，使用默认空 `allowed_origins`，重启后端。也可以在后端环境变量模式中设置 `NM__FRONTEND__MODE=external`、空的 `NM__FRONTEND__API_ORIGIN` 和 `NM__FRONTEND__ALLOWED_ORIGINS=[]`。[后端部署指南](https://docs.abdc.world/s/FRONTEND_DEPLOYMENT/)
3. 确认 Pages 项目的运行时兼容日期为 `2024-11-11` 或更新，以支持转发时的 `cache: no-store`，然后重新部署。Git 集成会自动发布仓库根目录的 `functions/`，并使用构建产物中的 `_routes.json`。只有 `/api/`、`/logout`、`/mail/report-images/` 和 `/open-api/v1/` 由 Function 转发，页面和静态资源继续由 Pages 提供。[运行时兼容选项](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-cache-no-store-http-standard-api) · [Pages Functions 入门](https://developers.cloudflare.com/pages/functions/get-started/) · [Functions 路由](https://developers.cloudflare.com/pages/functions/routing/)
4. 暂未登录时，访问 Pages 站点的 `/api/auth/session` 应返回后端的 `401`。检查 `/runtime-config.json` 的 `api_origin` 为空，再通过 Pages 域名登录、刷新、退出并验证实时更新。Function 返回 `503` 时检查上游变量，返回 `502` 时检查后端 HTTPS 入口是否可达。

浏览器始终访问 Pages 域名，因此该方式可以使用 `*.pages.dev` 配合不同站点的后端域名。Function 透传 Cookie、状态码及流式响应。通过 Pages 上传文件时仍受 Cloudflare 入站请求体大小限制，实时请求也计入 Functions 用量。[Cloudflare 请求限制](https://developers.cloudflare.com/workers/platform/limits/#request-and-response-limits)

#### 浏览器直连

在构建环境变量中设置 `FRONTEND_API_ORIGIN=https://api.example.com`。前端和后端使用同一站点下的不同 HTTPS origin，例如 `https://ui.example.com` 和 `https://api.example.com`。后端使用独立部署模式，允许实际访问的前端 origin。若后端使用自己的域名，请给 Pages 绑定同站点的自定义域名，并通过该域名访问控制台。部署自定义 CSP 时允许访问后端 API、资产图标和邮件预览图片。[后端部署指南](https://docs.abdc.world/s/FRONTEND_DEPLOYMENT/)
