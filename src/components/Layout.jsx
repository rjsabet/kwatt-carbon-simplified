import React from 'react';
import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';

export function Layout() {
    return (
        <div className="layout">
            <TopBar />
            <main style={{ minHeight: 'calc(100vh - 60px)', display: 'flex', flexDirection: 'column' }}>
                <Outlet />
            </main>
        </div>
    );
}
