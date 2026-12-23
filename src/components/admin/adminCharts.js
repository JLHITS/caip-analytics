import { BarElement, CategoryScale, Chart, Legend, LinearScale, Tooltip } from 'chart.js';

// The admin page loads without App.jsx, where the main app registers its chart
// parts. Without these, the first chart with data takes the whole page down.
Chart.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);
