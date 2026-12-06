# Daily Wins

Daily Wins 是一个用月历记录日常小事的 Web 应用。你可以提前安排任务，也可以补记已经做过的事。每天完成 3 项，月历就会标记这一天达成。换一台设备登录同一账号，仍能查看和编辑已保存的记录。

![Daily Wins 的月历和任务详情](dailyWins-front/preview.png)

*早期界面预览，包含示例任务。*

## 主要功能

- **浏览月历**，查看各天的任务进度，点开日期即可编辑当天的记录和备注。
- **管理任务**，把未完成的任务移到其他日期，或撤销刚执行的删除。
- **自动保存编辑**，失败时保留当前页面的输入并提供重试。多设备同时编辑同一任务时，版本校验可以防止旧修改覆盖新记录。
- **注册和登录**使用用户名和密码。每个账号有独立的月历，新账号从空月历开始。

## 项目结构

| 目录 | 内容 |
| --- | --- |
| [`dailyWins-front/`](dailyWins-front/) | HTML、CSS 和原生 JavaScript。Node.js 提供静态页面，并把 `/v1/*` 请求代理到后端。 |
| [`dailyWins-service/`](dailyWins-service/) | Go 和 Kratos 后端，通过 Protobuf 定义接口，用 GORM 将账号、会话和任务保存到 MySQL。 |
| [`docs/`](docs/) | 本地开发、API 和 Docker 发布说明。 |

## 本地运行

需要 Go 1.22.4+、Node.js 18+ 和 MySQL 8。首次运行前，准备一个 MySQL 数据库，参考 `dailyWins-service/configs/.env.example` 创建 `configs/.env`，填写数据库连接和 `AUTH_SECRET`。本地 HTTP 联调设置 `COOKIE_SECURE=false` 和 `ALLOWED_ORIGINS=http://localhost:5173`。 [完整开发说明](docs/local-development.md)

后端首次运行需要安装 `protoc` 和 Go 生成工具（后端目录下可运行 `make init`）。以下命令从仓库根目录开始，在 PowerShell 中执行。首次创建本地账号时运行 `init-account.ps1`。

```powershell
cd dailyWins-service
.\scripts\generate.ps1
.\scripts\init-account.ps1
go run ./cmd/dailyWins-service -conf ./configs -env local
```

另开一个终端，从仓库根目录启动前端。

```powershell
cd dailyWins-front
npm start
```

打开 [http://localhost:5173](http://localhost:5173)，用刚创建的账号登录。前端默认连接 `http://127.0.0.1:10006`，可通过 `API_TARGET` 指定其他后端地址。

## 注册与部署

公开注册由后端 YAML 中的 `auth.registration_enabled` 控制。本地默认关闭，使用 `-env prod` 的生产配置已开启。修改相应配置后重启后端即可生效。 [生产配置](dailyWins-service/configs/config-prod.yaml)

前后端分别提供 Dockerfile。GitHub Actions 会在 `master` 分支上的对应组件发生变更时构建镜像并发布到 GitHub Container Registry。 [Docker 与发布说明](docs/docker-and-actions.md) · [API 文档](docs/api.md)

本地检查可在前端目录运行 `npm test` 和 `npm run check`，在后端目录运行 `go test ./...`。
