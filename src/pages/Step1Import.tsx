import { useImportStore, type ImportedNovel } from "../store/useImportStore";

export default function Step1Import() {
  const { novels, addNovel, removeNovel } = useImportStore();

  const handleFileDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    // In production, use Tauri dialog/fs plugins for file import
    // For now, placeholder UI
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  return (
    <div className="step-page">
      <h2>步骤 1 · 导入 &amp; 配置</h2>

      {/* File drop zone */}
      <div
        className="drop-zone"
        onDrop={handleFileDrop}
        onDragOver={handleDragOver}
        data-testid="drop-zone"
      >
        <p>拖拽 .txt 文件到此处，或点击选择文件</p>
        <p className="hint">支持 1-5 本，自动识别 GBK/UTF-8 编码</p>
      </div>

      {/* Imported novels list */}
      {novels.length > 0 && (
        <div className="novel-list" data-testid="novel-list">
          {novels.map((novel, idx) => (
            <div key={idx} className="novel-card">
              <div className="novel-info">
                <span className="novel-name">{novel.fileName}</span>
                <span className="novel-stats">
                  {novel.chapters.length} 章 · {novel.totalWords.toLocaleString()} 字 ·
                  均 {novel.avgWordsPerChapter.toLocaleString()} 字/章
                </span>
              </div>
              <button
                className="remove-btn"
                onClick={() => removeNovel(idx)}
                data-testid={`remove-novel-${idx}`}
              >
                移除
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Chapter preview */}
      {novels.length > 0 && (
        <div className="chapter-preview" data-testid="chapter-preview">
          <h3>章节列表</h3>
          {novels.map((novel, nIdx) => (
            <div key={nIdx}>
              <h4>{novel.fileName}</h4>
              <table className="chapter-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>章节标题</th>
                    <th>字数</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {novel.chapters.map((ch, cIdx) => (
                    <tr
                      key={cIdx}
                      className={ch.words > 4000 ? "chapter-warn" : ""}
                    >
                      <td>{cIdx + 1}</td>
                      <td>{ch.title}</td>
                      <td>{ch.words.toLocaleString()}</td>
                      <td>
                        {ch.words > 4000 && (
                          <span className="warn-badge" data-testid="warn-badge">
                            超长
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
