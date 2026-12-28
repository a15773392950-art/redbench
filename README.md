# RedBencH(Anjie)

[redbench.art](https://redbench.art/) 的独立源码。日常更新只需修改 [resource/image](resource/image) 或 [src](src)，提交并推送至 `main`。Vercel 安装依赖，运行 `npm run release`，自动生成作品清单和静态页面。只有通过测试的构建才会发布。构建产物、原始 PDF 和旧站不进入发布目录。

在 GitHub Desktop 中选中 `redbench` 和 `main`，点击 `Commit to main` 后再点 `Push origin`。可在 [GitHub 提交记录](https://github.com/a15773392950-art/redbench/commits/main/) 查看每次发布的状态。

## 更新作品

每件作品对应一个“序号 空格 作品名”文件夹，例如 [4 邮来邮去](resource/image/4%20邮来邮去)。新增作品时，使用现有最大序号加一。网站和 `works.json` 按序号从大到小排列，最新作品排在最前。网址只使用作品名。更换图片时请移除同名旧图，保留一个版本，避免 WebP 优先于新加入的 JPG 或 PNG。

WORKS 在电脑端使用三列瀑布流，按封面原比例依次排到当前最短的一列，悬停换图不改变位置。手机端按作品顺序单列展示，适用于宽度不超过 768 像素的窗口和高度不超过 540 像素的触控横屏。手机端详情页保留文字、照片和视频，隐藏翻页画册。

- `cover.webp` 为封面，`title.webp` 为悬停时的图片。
- `content.md` 写正文，`**文字**` 表示加重，`==文字==` 使用网站主题红，`==**文字**==` 同时标红和加重。`sort.md` 写分类。
- `photo/` 放照片或视频，按文件名中的数字排序。支持 WebP、PNG、JPG、AVIF 和 GIF。上传已压缩的 H.264 视频时使用 `6.web.mp4` 这样的文件名，以便直接使用。可选的视频预览图放在同目录的 `posters/` 下，命名为 `年月日时分_视频 SHA-256 前 16 位.webp`。更换视频会自动忽略旧预览。
- `book/pages/` 可选，按序号放置单页图片。特殊折页请保留对应的 `book.json`。翻页组件及授权信息在 [reader](reader)。
- [info](resource/image/info) 存放个人介绍。[info/photo](resource/image/info/photo) 里的照片按第一个数字分格，第二个数字决定叠放顺序。例如 `1 1.jpg` 叠在 `1 2.jpg` 的右下角，`2.jpg` 单独占第二格。只有 INFO 照片可以点开放大。

这是公开仓库，提交前请检查 GitHub Desktop 中的文件清单。仅提交可以公开的素材。

## 本地查看

第一次从 GitHub 下载后，使用 Node.js 22.12 或更高版本，双击 [更新作品](202612162217_更新作品.command)，或执行 `npm ci` 和 `npm run build`。生成后可直接双击根目录的 `index.html` 离线浏览。本地编辑后重新构建即可刷新离线副本。线上发布不依赖本地预览。

`npm test` 生成静态文件并检查导航、字体、图片、作品清单及画册。网页用图和字体子集在构建时生成，`dist/` 和根目录的 `index.html` 无需提交。
