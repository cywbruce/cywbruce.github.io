# cywbruce

个人 Markdown 博客（Vite + React 静态站），发布至 GitHub Pages。

## 针对 Kindle 优化

本站针对 Kindle 浏览器进行了专门优化：
- 适配 e-ink 屏幕的字体和配色
- 简化动画效果，减少刷新闪烁
- 提供清晰的阅读顺序指引
- [查看 Kindle 阅读指南](/posts/guides/kindle-reading-guide/)

## 新增文章

在 `content/posts/` 下新增 `*.md` 文件；也可用**子目录分类**，例如 Java 相关：

```text
content/posts/hello-blog.md          → /posts/hello-blog/
content/posts/java/jvm-gc-basics.md  → /posts/java/jvm-gc-basics/
```

相对 `content/posts/` 的路径（不含 `.md`）即为 slug；子目录名会出现在列表的分类标签上。

Frontmatter 必填：

```yaml
---
title: 文章标题
date: 2026-11-01
summary: 可选摘要
---
```

可选 `interview: false`：文章里的「主问」不收录进面试题库，只作为普通文章阅读。

缺少 `title` 或 `date` 时，`npm run build` 会失败并打印文件路径。


## 离线电子书（Kindle）

```bash
npm run offline
```

按栏目把文章拆成四本 EPUB，放在 `offline/`：

| 文件 | 内容 |
|---|---|
| `cywbruce-prep.epub` | 实战题库 |
| `cywbruce-lab.epub` | 面试定级体系 |
| `cywbruce-algo.epub` | 算法笔试（精简版、急救速成、104 题、50 题清单、基础题解） |
| `cywbruce-notes.epub` | 技术笔记（其余所有栏目，新栏目自动归入） |

每本都有总目录和每篇的「本文目录」；同一本书内的站内链接改为书内跳转，指向另一本书的链接改到线上网站。
本机装了 [Calibre](https://calibre-ebook.com) 时，会同时生成同名 `.azw3`。

- AZW3：USB 连接 Kindle，拷进 `documents` 文件夹。
- EPUB：用 [Send to Kindle](https://www.amazon.com/sendtokindle) 发送。

`offline/` 已在 `.gitignore` 中，不会提交。文章更新后重新运行即可，每本书的 ID 固定，再次发送会覆盖 Kindle 上的同一本。

## 本地开发

```bash
npm install
npm run dev
```

预览生产构建：

```bash
npm run build
npm run preview
```

## 发布

推送到 `main` 后，GitHub Actions 会自动执行 `npm ci` → `npm run build`，并将 `dist` 部署到 GitHub Pages。

请在仓库 **Settings → Pages → Source** 中选择 **GitHub Actions**（不要使用「Deploy from a branch」）。
