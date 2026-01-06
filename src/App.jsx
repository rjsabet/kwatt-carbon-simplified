import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Auth } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { Editor } from './pages/Editor';
import { AuthProvider, useAuth } from './components/AuthProvider';

function AppRoutes() {
  const { session } = useAuth();
  const location = useLocation();

  return (
    <Routes>
      <Route path="/auth" element={!session ? <Auth /> : <Navigate to={`/${location.search}`} replace />} />
      {/* Protected Routes */}
      <Route path="/" element={<Layout />}>
        <Route index element={session ? <Dashboard /> : <Navigate to="/auth" />} />
        <Route path="project/:id" element={session ? <Editor /> : <Navigate to="/auth" />} />
      </Route>
    </Routes>
  );
}

function App() {
  return (
    <Router>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </Router>
  );
}

export default App;
