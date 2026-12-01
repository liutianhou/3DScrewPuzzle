# 3D 螺丝大师 — Cocos Creator 3.8 工程

本项目是由 **《3D 螺丝大师》** 完整移植而来的 **Cocos Creator 3.8.x（兼容 3.8.8）** 原生 3D TypeScript 工程，零外部美术与音效依赖，打开编辑器即可直接运行预览。

## 核心特性

- **全程序化 3D 渲染**：使用 Cocos Creator 3.8 `primitives` + `utils.MeshUtils.createMesh` 与 `builtin-standard` PBR 材质构建多部件金属螺丝、半透明亚克力/木纹/阳极氧化挡板、核心机架、粒子火花与工作台底座。
- **完整立体拆解玩法**：
  - 6 座手工 3D 模型关卡（棱镜魔方、积木小屋、复古机甲、星际火箭、精密齿轮塔、机械神殿）+ 第 7 关起无尽大师工坊。
  - 自由 360° 触控/鼠标拖拽轨道旋转与滚轮缩放。
  - 基于 `geometry.Ray` 与 `geometry.OBB` 的真实 3D 层级遮挡判定。
  - 拧出旋转动画、挡板重力坠落物理、3 孔颜色工具盒、暂存孔位与自动级联转移。
  - 4 种工坊道具（加孔位、磁吸清孔、加工具盒、透视提示）与撤销功能。
- **成就与本地存档系统**：基于 `sys.localStorage` 自动追踪并保存累计拆除螺丝数、最快通关速度、当前/最高连胜纪录与 10 项分级成就，解锁时自动弹出通知横幅。
- **跨平台适配**：支持 Web Mobile / Desktop、微信小游戏、Android / iOS 原生构建。

## 如何在 Cocos Creator 3.8 中打开

1. 安装 **Cocos Dashboard** 及 **Cocos Creator 3.8.8**（兼容 3.8.0+）。
2. 在 Dashboard 中点击 **打开（Open）**，选择本目录（包含 `package.json` 和 `assets/` 的文件夹）。
3. 首次打开时，编辑器会自动生成 `temp/tsconfig.cocos.json` 与资源缓存，随后自动加载 `assets/scenes/Main.scene`。
4. 点击顶部工具栏的 **预览（Play）** 即可直接运行体验。

## 推送到你的 GitHub 私人仓库

项目已内置适配 Cocos Creator 3.8 的 `.gitignore`（自动忽略 `library/`、`temp/`、`local/`、`build/`、`profiles/`），在本地终端进入本目录后执行：

```bash
git init
git add .
git commit -m "feat: 3D 螺丝大师 Cocos Creator 3.8 工程"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<你的私人仓库名>.git
git push -u origin main
```
