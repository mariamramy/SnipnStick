import { NavLink } from 'react-router-dom'
import './NavBar.css'

export default function NavBar() {
    return (
        <nav className="nav-bar">
            <span className="nav-brand">SnipNStick</span>
            <div className="nav-links">
                <NavLink to="/" end className={({ isActive }) => isActive ? 'active' : ''}>Library</NavLink>
                <NavLink to="/objects" className={({ isActive }) => isActive ? 'active' : ''}>Objects</NavLink>
                <NavLink to="/print" className={({ isActive }) => isActive ? 'active' : ''}>Print sheets</NavLink>
            </div>
        </nav>
    )
}
