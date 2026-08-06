# 自定义 NSIS 脚本 —— electron-builder 会自动 include 本文件(buildResources/installer.nsh)
#
# 目的:升级 / 卸载时保留用户数据目录 data\
#       (data\db\construction.db + data\files\ 里的所有附件照片)
#
# 背景:本项目是"便携式"设计,数据目录就在安装目录里(见 src/main/paths.js):
#
#     <安装目录>\
#     ├── 智慧工地项目管理工具.exe
#     ├── resources\
#     └── data\            ← 用户数据
#
#       而 electron-builder 默认的卸载逻辑
#       (node_modules/app-builder-lib/templates/nsis/uninstaller.nsh)是:
#
#         ${if} ${isUpdated}
#           Call un.atomicRMDir      # 把 $INSTDIR 全部搬进 $PLUGINSDIR
#         ${endif}
#         RMDir /r $INSTDIR          # 然后整个删掉
#
#       $PLUGINSDIR 在安装器退出时销毁 => data\ 连同数据库和照片一起没了。
#       定义 customRemoveFiles 宏可以整体接管这段删除逻辑。
#
# ⚠️ 生效时机:升级时真正执行删除的是【旧版本】自带的卸载程序。所以本宏要等到
#    下一次升级才起作用 —— 从带有本脚本的版本升级到再下一个版本时才安全。
#    从 1.0.0 升级上来的那一次,仍需手动备份 data\。
#
# ⚠️ 正常卸载(控制面板 → 卸载)同样会保留 data\,安装目录不会被清空。
#    确实要连数据一起删的话,卸载后手动删除该文件夹。

!macro customRemoveFiles
  Push $R6
  Push $R7
  Push $R8

  # 先离开 $INSTDIR,否则目录被占用删不掉
  SetOutPath $TEMP

  # 枚举 $INSTDIR,删掉除 data 之外的所有内容。
  # 边枚举边删可能漏掉条目(FindNext 的快照行为),所以多跑几遍兜底。
  StrCpy $R8 0
  ${Do}
    IntOp $R8 $R8 + 1

    ClearErrors
    FindFirst $R6 $R7 "$INSTDIR\*.*"
    ${DoWhile} $R7 != ""
      ${If} $R7 != "."
      ${AndIf} $R7 != ".."
      ${AndIf} $R7 != "data"
        ${If} ${FileExists} "$INSTDIR\$R7\*.*"
          RMDir /r "$INSTDIR\$R7"
        ${Else}
          Delete "$INSTDIR\$R7"
        ${EndIf}
      ${EndIf}
      FindNext $R6 $R7
    ${Loop}
    FindClose $R6
  ${LoopUntil} $R8 >= 3

  # 只在目录已空时删除它(即没有 data\ 需要保留的情况),非递归,不会误删数据
  RMDir "$INSTDIR"

  Pop $R8
  Pop $R7
  Pop $R6
!macroend
