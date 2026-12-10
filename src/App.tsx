import { BrowserRouter, Routes, Route } from 'react-router-dom'
import NavBar from './components/Layout/NavBar'
import FeedbackHost from './components/Feedback/FeedbackHost'
import HomePage from './components/HomePage/HomePage'
import FolderView from './components/Folder/FolderView'
import StickerEditor from './components/StickerEditor/StickerEditor'
import ObjectCanvasList from './components/ObjectCanvas/ObjectCanvasList'
import ObjectCanvasEditor from './components/ObjectCanvas/ObjectCanvasEditor'
import PrintCanvasList from './components/PrintCanvas/PrintCanvasList'
import PrintCanvasEditor from './components/PrintCanvas/PrintCanvasEditor'

function App() {
  return (
    <BrowserRouter>
      <NavBar />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/folder/:folderId" element={<FolderView />} />
        <Route path="/sticker/:stickerId" element={<StickerEditor />} />
        <Route path="/objects" element={<ObjectCanvasList />} />
        <Route path="/objects/:canvasId" element={<ObjectCanvasEditor />} />
        <Route path="/print" element={<PrintCanvasList />} />
        <Route path="/print/:sheetId" element={<PrintCanvasEditor />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
      <FeedbackHost />
    </BrowserRouter>
  )
}

export default App
