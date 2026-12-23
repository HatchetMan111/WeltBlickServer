import { Route, Routes, Navigate } from 'react-router-dom'
import Layout from './pages/Layout.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Places from './pages/Places.jsx'
import Shows from './pages/Shows.jsx'
import ShowEditor from './pages/ShowEditor.jsx'
import Show from './pages/Show.jsx'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/orte" element={<Places />} />
        <Route path="/shows" element={<Shows />} />
        <Route path="/shows/:id" element={<ShowEditor />} />
      </Route>
      <Route path="/show/:slug" element={<Show />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
