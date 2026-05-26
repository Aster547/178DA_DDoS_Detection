import React, { useState, useMemo } from 'react';
import { 
  ShieldAlert, 
  Activity, 
  Server, 
  AlertTriangle, 
  BarChart2, 
  HelpCircle,
  ArrowRight,
  Target,
  ChevronLeft,
  ChevronRight,
  Sliders
} from 'lucide-react';

// --- THE 38 CONTINUOUS FLOW STATISTICS ---
const continuousStatsKeys = [
  "fwd_packets_IAT_total", "fwd_packets_IAT_max", "fwd_packets_IAT_mean", "packet_IAT_total", 
  "fwd_packets_IAT_median", "packet_IAT_max", "fwd_packets_IAT_min", "fwd_packets_IAT_mode", 
  "packets_IAT_mean", "packets_IAT_median", "packets_IAT_mode", "packet_IAT_min", 
  "fwd_init_win_bytes", "mean_header_bytes", "median_header_bytes", "fwd_mean_header_bytes", 
  "fwd_min_header_bytes", "fwd_mode_header_bytes", "fwd_median_header_bytes", "fwd_max_header_bytes", 
  "min_header_bytes", "mode_header_bytes", "max_header_bytes", "fwd_total_header_bytes", 
  "total_header_bytes", "syn_flag_percentage_in_total", "fwd_syn_flag_percentage_in_total", 
  "packets_rate", "duration", "mean_packets_delta_time", "median_packets_delta_time", 
  "syn_flag_counts", "mode_packets_delta_time", "fwd_syn_flag_counts", "ack_flag_percentage_in_total", 
  "rst_flag_percentage_in_total", "rst_flag_counts", "bwd_packets_IAT_max"
];

// --- MOCK DATA GENERATOR ---
const generateMockData = () => {
  const baseFlows = [
    { id: 'FLW-001', time: '10:42:01', src: '192.168.1.105', dst: '10.0.0.50', triage: 'attack', granular: 'attack-tcp-bypass-v1', confidence: 0.98, confRange: [0.95, 0.99] },
    { id: 'FLW-002', time: '10:42:03', src: '203.0.113.42', dst: '10.0.0.80', triage: 'dubious', granular: 'suspicious', confidence: 0.72, confRange: [0.45, 0.85] },
    { id: 'FLW-003', time: '10:42:05', src: '198.51.100.12', dst: '10.0.0.22', triage: 'attack', granular: 'attack-tcp-flag-syn', confidence: 0.94, confRange: [0.91, 0.97] },
    { id: 'FLW-004', time: '10:42:06', src: '10.0.0.15', dst: '8.8.8.8', triage: 'benign', granular: 'benign-http', confidence: 0.99, confRange: [0.98, 0.99] },
    { id: 'FLW-005', time: '10:42:10', src: '45.22.19.100', dst: '10.0.0.50', triage: 'dubious', granular: 'attack-udp-flood', confidence: 0.68, confRange: [0.30, 0.82] },
    { id: 'FLW-006', time: '10:42:11', src: '10.0.0.112', dst: '192.168.1.1', triage: 'benign', granular: 'benign-ssh', confidence: 0.96, confRange: [0.92, 0.98] },
    { id: 'FLW-007', time: '10:42:15', src: '172.16.0.4', dst: '10.0.0.80', triage: 'attack', granular: 'attack-tcp-bypass-v1', confidence: 0.99, confRange: [0.98, 0.99] },
    { id: 'FLW-008', time: '10:42:17', src: '10.0.0.22', dst: '8.8.4.4', triage: 'benign', granular: 'benign-dns', confidence: 0.95, confRange: [0.90, 0.97] },
    { id: 'FLW-009', time: '10:42:18', src: '203.0.113.10', dst: '10.0.0.50', triage: 'attack', granular: 'attack-http-slowloris', confidence: 0.88, confRange: [0.81, 0.92] },
    { id: 'FLW-010', time: '10:42:22', src: '198.51.100.5', dst: '10.0.0.50', triage: 'dubious', granular: 'suspicious', confidence: 0.65, confRange: [0.40, 0.75] },
    { id: 'FLW-011', time: '10:42:25', src: '10.0.0.100', dst: '1.1.1.1', triage: 'benign', granular: 'benign-https', confidence: 0.99, confRange: [0.98, 1.00] },
    { id: 'FLW-012', time: '10:42:26', src: '192.168.1.200', dst: '10.0.0.22', triage: 'attack', granular: 'attack-udp-flood-v2', confidence: 0.97, confRange: [0.94, 0.99] },
    { id: 'FLW-013', time: '10:42:30', src: '45.22.19.102', dst: '10.0.0.80', triage: 'attack', granular: 'attack-tcp-flag-syn', confidence: 0.91, confRange: [0.85, 0.95] },
    { id: 'FLW-014', time: '10:42:31', src: '10.0.0.45', dst: '8.8.8.8', triage: 'benign', granular: 'benign-http', confidence: 0.97, confRange: [0.95, 0.99] },
    { id: 'FLW-015', time: '10:42:35', src: '203.0.113.99', dst: '10.0.0.50', triage: 'dubious', granular: 'attack-tcp-bypass-v1', confidence: 0.78, confRange: [0.60, 0.85] },
  ];

  return baseFlows.map(flow => {
    const stats = {};
    // Base packet rate depending on triage to make the graph look interesting
    const baseRate = flow.triage === 'attack' ? 2000 : flow.triage === 'benign' ? 200 : 800;
    
    continuousStatsKeys.forEach(key => {
      if (key === 'packets_rate') {
        stats[key] = (baseRate + (Math.random() * 500 - 250)).toFixed(2);
        flow.packets_rate = parseFloat(stats[key]);
      } else {
        stats[key] = (Math.random() * 1000).toFixed(2);
      }
    });
    return { ...flow, stats };
  });
};

const allFlows = generateMockData();

// --- COMPONENTS ---

// 1. Custom SVG Donut Chart for Triage
const TriagePieChart = ({ data }) => {
  const counts = { attack: 0, benign: 0, dubious: 0 };
  data.forEach(d => counts[d.triage]++);
  const total = data.length;
  
  let currentOffset = 0;
  const slices = [
    { type: 'attack', count: counts.attack, color: '#ef4444' }, // Red
    { type: 'dubious', count: counts.dubious, color: '#f59e0b' }, // Amber
    { type: 'benign', count: counts.benign, color: '#10b981' }   // Emerald
  ];

  return (
    <div className="flex items-center space-x-6 h-full">
      <div className="w-32 h-32 relative">
        <svg viewBox="0 0 100 100" className="w-full h-full transform -rotate-90">
          {slices.map((slice, i) => {
            if (slice.count === 0) return null;
            const percentage = (slice.count / total) * 100;
            const strokeDasharray = `${percentage} ${100 - percentage}`;
            const offset = currentOffset;
            currentOffset -= percentage;
            
            return (
              <circle 
                key={i} 
                r="35" cx="50" cy="50" 
                fill="transparent" 
                stroke={slice.color} 
                strokeWidth="20" 
                strokeDasharray={strokeDasharray} 
                strokeDashoffset={offset} 
                className="transition-all duration-500"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center flex-col">
          <span className="text-2xl font-bold text-slate-100">{total}</span>
          <span className="text-[10px] text-slate-400 uppercase">Flows</span>
        </div>
      </div>
      <div className="space-y-3 flex-1">
        {slices.map(slice => (
          <div key={slice.type} className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: slice.color }}></span>
              <span className="text-sm text-slate-300 capitalize">{slice.type}</span>
            </div>
            <span className="font-mono text-sm">{slice.count} ({(slice.count/total*100).toFixed(0)}%)</span>
          </div>
        ))}
      </div>
    </div>
  );
};

// 2. Custom SVG Time Series & Slider
const TimeSeriesWithSlider = ({ data, currentPage, itemsPerPage, onPageChange }) => {
  const maxRate = Math.max(...data.map(d => d.packets_rate));
  const minRate = 0;
  
  // Map points to SVG coordinates (ViewBox 0 0 1000 200)
  const points = data.map((d, i) => {
    const x = (i / (data.length - 1)) * 960 + 20; // 20px padding
    const y = 180 - (d.packets_rate / maxRate) * 160; // 20px top/bottom padding
    return { ...d, x, y };
  });

  // Calculate Highlight Box for Current Page
  const totalPages = Math.ceil(data.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage - 1, data.length - 1);
  
  const startX = (startIndex / (data.length - 1)) * 960 + 20;
  const endX = (endIndex / (data.length - 1)) * 960 + 20;

  return (
    <div className="w-full flex flex-col justify-between h-full">
      <div className="relative w-full h-32 bg-slate-950/50 rounded border border-slate-800">
        <svg viewBox="0 0 1000 200" preserveAspectRatio="none" className="w-full h-full">
          {/* Highlight Window */}
          <rect x={startX} y="0" width={Math.max(endX - startX, 10)} height="200" fill="rgba(59, 130, 246, 0.15)" />
          <rect x={startX} y="0" width={Math.max(endX - startX, 10)} height="200" fill="none" stroke="rgba(59, 130, 246, 0.5)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeDasharray="4 4" />
          
          {/* Connecting Line */}
          <polyline 
            points={points.map(p => `${p.x},${p.y}`).join(' ')} 
            fill="none" stroke="#475569" strokeWidth="2" vectorEffect="non-scaling-stroke" 
          />
          
          {/* Data Points */}
          {points.map((p, i) => (
            <circle 
              key={i} cx={p.x} cy={p.y} r="5" 
              fill={p.triage === 'attack' ? '#ef4444' : p.triage === 'benign' ? '#10b981' : '#f59e0b'} 
              stroke="#0f172a" strokeWidth="2"
              vectorEffect="non-scaling-stroke" 
            />
          ))}
        </svg>
      </div>
      
      {/* Bidirectional Slider */}
      <div className="mt-4 px-2">
        <input 
          type="range" 
          min="1" 
          max={totalPages} 
          value={currentPage} 
          onChange={(e) => onPageChange(Number(e.target.value))} 
          className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
        />
        <div className="flex justify-between text-xs text-slate-500 mt-1 font-mono">
          <span>Oldest</span>
          <span>Time Window Slider</span>
          <span>Newest</span>
        </div>
      </div>
    </div>
  );
};


export default function App() {
  const [activeTab, setActiveTab] = useState('triage');
  const [selectedFlow, setSelectedFlow] = useState(null);
  const [selectedShapClass, setSelectedShapClass] = useState('All Classes');
  
  // Pagination / Time Series State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;
  const totalPages = Math.ceil(allFlows.length / itemsPerPage);

  const paginatedFlows = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return allFlows.slice(start, start + itemsPerPage);
  }, [currentPage]);

  const handleRowClick = (flow) => {
    setSelectedFlow(flow);
    setActiveTab('drilldown');
  };

  return (
    <div className="flex h-screen bg-slate-950 text-slate-200 font-sans">
      
      {/* SIDEBAR */}
      <div className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col">
        <div className="p-4 border-b border-slate-800 flex items-center space-x-2">
          <ShieldAlert className="text-blue-500" size={24} />
          <span className="font-bold text-lg tracking-wider text-slate-100">BCCC SOC</span>
        </div>
        
        <nav className="flex-1 py-4 space-y-1">
          <button 
            onClick={() => {setActiveTab('triage'); setSelectedFlow(null);}}
            className={`w-full flex items-center space-x-3 px-4 py-3 text-sm transition-colors ${activeTab === 'triage' ? 'bg-blue-900/30 text-blue-400 border-r-2 border-blue-500' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Activity size={18} />
            <span>Live Triage Feed</span>
          </button>
          
          <button 
            onClick={() => setActiveTab('dubious')}
            className={`w-full flex items-center justify-between px-4 py-3 text-sm transition-colors ${activeTab === 'dubious' ? 'bg-blue-900/30 text-blue-400 border-r-2 border-blue-500' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <div className="flex items-center space-x-3">
              <HelpCircle size={18} />
              <span>Dubious Queue</span>
            </div>
            <span className="bg-amber-500/20 text-amber-400 text-xs py-0.5 px-2 rounded-full">4</span>
          </button>

          <button 
            onClick={() => setActiveTab('health')}
            className={`w-full flex items-center space-x-3 px-4 py-3 text-sm transition-colors ${activeTab === 'health' ? 'bg-blue-900/30 text-blue-400 border-r-2 border-blue-500' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <BarChart2 size={18} />
            <span>Model Health & SHAP</span>
          </button>
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs text-slate-500">
          Model: B1D-CNN Hybrid v2<br/>
          Min Coverage Constraint: 80%
        </div>
      </div>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col overflow-hidden">
        
        {/* HEADER */}
        <header className="h-16 border-b border-slate-800 flex items-center justify-between px-6 bg-slate-900/50">
          <h1 className="text-xl font-semibold capitalize text-slate-100">
            {activeTab === 'drilldown' && selectedFlow ? `Incident Drill-Down: ${selectedFlow.id}` : 
             activeTab === 'triage' ? 'Operational Triage Feed' : 
             activeTab === 'dubious' ? 'Manual Abstention Queue' : 
             'Model Health & Global SHAP'}
          </h1>
          <div className="flex items-center space-x-4 text-sm">
            <div className="flex items-center space-x-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-slate-400">System Active</span>
            </div>
          </div>
        </header>

        {/* SCROLLABLE CONTENT */}
        <main className="flex-1 overflow-auto p-6">
          
          {/* --- VIEW 1: LIVE TRIAGE --- */}
          {activeTab === 'triage' && (
            <div className="space-y-6">
              
              {/* Analytics KPIs Row */}
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-slate-900 p-4 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-sm mb-1">Flows Analyzed (1h)</div>
                  <div className="text-2xl font-bold">142,854</div>
                </div>
                <div className="bg-slate-900 p-4 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-sm mb-1 flex justify-between">
                    <span>System Coverage Rate</span>
                    <span className="text-emerald-400 text-xs mt-1">Target &gt; 80%</span>
                  </div>
                  <div className="text-2xl font-bold text-emerald-400">84.2%</div>
                </div>
                <div className="bg-slate-900 p-4 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-sm mb-1">Pending Dubious Review</div>
                  <div className="text-2xl font-bold text-amber-400">4</div>
                </div>
              </div>

              {/* Analytics Charts Row */}
              <div className="grid grid-cols-3 gap-6 h-56">
                {/* 3-Class Pie Chart */}
                <div className="col-span-1 bg-slate-900 p-5 rounded-lg border border-slate-800 flex flex-col">
                  <h3 className="text-slate-400 text-sm font-medium mb-2">3-Class Operational Triage</h3>
                  <div className="flex-1">
                    <TriagePieChart data={allFlows} />
                  </div>
                </div>

                {/* Packets Rate Time Series */}
                <div className="col-span-2 bg-slate-900 p-5 rounded-lg border border-slate-800 flex flex-col">
                  <div className="flex justify-between items-end mb-2">
                    <h3 className="text-slate-400 text-sm font-medium">Packets Rate (Time Series)</h3>
                    <span className="text-xs text-slate-500">Syncs with Data Table</span>
                  </div>
                  <div className="flex-1">
                    <TimeSeriesWithSlider 
                      data={allFlows} 
                      currentPage={currentPage} 
                      itemsPerPage={itemsPerPage} 
                      onPageChange={setCurrentPage} 
                    />
                  </div>
                </div>
              </div>

              {/* Triage Table */}
              <div className="bg-slate-900 rounded-lg border border-slate-800 flex flex-col">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-4 font-medium">Time</th>
                        <th className="p-4 font-medium">Flow ID</th>
                        <th className="p-4 font-medium">Source -{'>'} Dest</th>
                        <th className="p-4 font-medium">Operational Triage (3-Class)</th>
                        <th className="p-4 font-medium">Granular Class (26-Class)</th>
                        <th className="p-4 font-medium">Median Conf.</th>
                        <th className="p-4 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {paginatedFlows.map((flow) => (
                        <tr 
                          key={flow.id} 
                          className="hover:bg-slate-800/50 cursor-pointer transition-colors"
                          onClick={() => handleRowClick(flow)}
                        >
                          <td className="p-4 text-slate-400">{flow.time}</td>
                          <td className="p-4 text-blue-400 font-mono">{flow.id}</td>
                          <td className="p-4">{flow.src} &rarr; {flow.dst}</td>
                          <td className="p-4">
                            <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                              flow.triage === 'attack' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                              flow.triage === 'dubious' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                              'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            }`}>
                              {flow.triage.toUpperCase()}
                            </span>
                          </td>
                          <td className="p-4 font-mono text-xs text-slate-300">{flow.granular}</td>
                          <td className="p-4">
                             <div className="flex items-center space-x-2">
                               <span className={flow.confidence < 0.8 ? 'text-amber-400' : 'text-slate-300'}>
                                 {(flow.confidence * 100).toFixed(1)}%
                               </span>
                             </div>
                          </td>
                          <td className="p-4">
                            <button className="text-slate-400 hover:text-white flex items-center text-xs">
                              Analyze <ArrowRight size={14} className="ml-1" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                
                {/* Pagination Controls */}
                <div className="p-4 border-t border-slate-800 bg-slate-950/50 flex items-center justify-between text-sm">
                  <span className="text-slate-500">
                    Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, allFlows.length)} of {allFlows.length} flows
                  </span>
                  <div className="flex space-x-2">
                    <button 
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="px-3 py-1 bg-slate-800 rounded text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                    >
                      <ChevronLeft size={16} className="mr-1"/> Prev
                    </button>
                    <div className="px-3 py-1 flex items-center justify-center font-mono text-slate-400 bg-slate-900 rounded">
                      Page {currentPage} of {totalPages}
                    </div>
                    <button 
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="px-3 py-1 bg-slate-800 rounded text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                    >
                      Next <ChevronRight size={16} className="ml-1"/>
                    </button>
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* --- VIEW 2: ALERT DRILL-DOWN (LOCAL SHAP & FEATURES) --- */}
          {activeTab === 'drilldown' && selectedFlow && (
            <div className="space-y-6 animate-in fade-in duration-300">
              
              <button onClick={() => setActiveTab('triage')} className="text-blue-400 hover:text-blue-300 text-sm flex items-center">
                &larr; Back to Triage Feed
              </button>

              {/* Story 2 & 4: Granular Classification & Epistemic Uncertainty */}
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-slate-900 p-5 rounded-lg border border-slate-800 flex flex-col justify-center">
                  <h3 className="text-slate-400 text-sm font-medium mb-4">Model Classification</h3>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-500 mb-1">Operational (3-Class)</div>
                      <div className={`text-xl font-bold capitalize ${
                            selectedFlow.triage === 'attack' ? 'text-red-400' :
                            selectedFlow.triage === 'dubious' ? 'text-amber-400' :
                            'text-emerald-400'
                          }`}>{selectedFlow.triage}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-500 mb-1">Granular Prediction (26-Class)</div>
                      <div className="text-lg font-mono text-slate-200 bg-slate-950 px-3 py-1 rounded border border-slate-800">{selectedFlow.granular}</div>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                  <h3 className="text-slate-400 text-sm font-medium mb-4 flex justify-between">
                    <span>Epistemic Uncertainty (T=30 Ensemble)</span>
                    <span className="text-xs bg-slate-800 px-2 py-0.5 rounded text-slate-300">Calibrated Threshold: 80%</span>
                  </h3>
                  <div className="mb-2 flex justify-between items-end">
                    <span className="text-2xl font-bold text-slate-100">{(selectedFlow.confidence * 100).toFixed(1)}% <span className="text-sm font-normal text-slate-500">Median</span></span>
                  </div>
                  {/* Uncertainty Visualization */}
                  <div className="relative h-4 bg-slate-800 rounded-full w-full overflow-hidden mt-4">
                    {/* Range Bar */}
                    <div 
                      className="absolute h-full bg-blue-500/30 border-x border-blue-400"
                      style={{ 
                        left: `${selectedFlow.confRange[0] * 100}%`, 
                        width: `${(selectedFlow.confRange[1] - selectedFlow.confRange[0]) * 100}%` 
                      }}
                    ></div>
                    {/* Median Tick */}
                    <div 
                      className="absolute h-full w-1 bg-white z-10"
                      style={{ left: `${selectedFlow.confidence * 100}%` }}
                    ></div>
                    {/* Action Threshold Line */}
                    <div className="absolute h-full w-0.5 bg-red-500/50 left-[80%] z-0 border-l border-dashed border-red-500"></div>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500 mt-2">
                    <span>0%</span>
                    <span>95% Credible Interval: {(selectedFlow.confRange[0]*100).toFixed(0)}% - {(selectedFlow.confRange[1]*100).toFixed(0)}%</span>
                    <span>100%</span>
                  </div>
                </div>
              </div>

              {/* Local SHAP (User Story 9) */}
              <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                <h3 className="text-slate-200 font-medium mb-1">Local Feature Attribution (SHAP)</h3>
                <p className="text-xs text-slate-400 mb-6">Shows exactly which features pushed this specific flow toward '{selectedFlow.granular}' prediction.</p>
                
                <div className="space-y-4">
                  {[
                    { name: 'dst_port', val: '80', impact: 0.24, dir: 'pos' },
                    { name: 'src_port', val: '44310', impact: 0.18, dir: 'pos' },
                    { name: 'fwd_init_win_bytes', val: selectedFlow.stats.fwd_init_win_bytes, impact: 0.15, dir: 'pos' },
                    { name: 'duration', val: `${selectedFlow.stats.duration}µs`, impact: -0.05, dir: 'neg' },
                  ].map((feat, i) => (
                    <div key={i} className="flex items-center text-sm">
                      <div className="w-48 font-mono text-slate-300 truncate pr-2">{feat.name} <span className="text-slate-500 ml-1">({feat.val})</span></div>
                      <div className="flex-1 flex items-center justify-center relative h-6">
                        <div className="absolute w-full h-px bg-slate-700 top-1/2"></div>
                        <div className="absolute w-px h-full bg-slate-500 left-1/2 z-10"></div>
                        
                        {feat.dir === 'pos' ? (
                           <div className="absolute left-1/2 h-4 bg-red-500/80 rounded-r-sm z-20" style={{ width: `${feat.impact * 200}%` }}></div>
                        ) : (
                           <div className="absolute right-1/2 h-4 bg-emerald-500/80 rounded-l-sm z-20" style={{ width: `${Math.abs(feat.impact) * 200}%` }}></div>
                        )}
                      </div>
                      <div className="w-16 text-right font-mono text-xs">
                        <span className={feat.dir === 'pos' ? 'text-red-400' : 'text-emerald-400'}>
                          {feat.dir === 'pos' ? '+' : '-'}{Math.abs(feat.impact)}
                        </span>
                      </div>
                    </div>
                  ))}
                  <div className="flex justify-between text-xs text-slate-500 px-48 mt-2">
                    <span>&larr; Pushes to Benign</span>
                    <span>Baseline Prob.</span>
                    <span>Pushes to Attack &rarr;</span>
                  </div>
                </div>
              </div>

              {/* Data Preprocessing View (Ports vs Numeric) */}
              <div className="grid grid-cols-4 gap-6">
                
                {/* Routing Identifiers (Bypasses Convolutions) */}
                <div className="col-span-1 bg-slate-900 p-5 rounded-lg border border-indigo-900/50 relative overflow-hidden h-fit">
                  <div className="absolute top-0 right-0 bg-indigo-500/20 text-indigo-300 text-[10px] px-2 py-1 rounded-bl-lg font-mono">Embedding Branch</div>
                  <h3 className="text-slate-200 font-medium mb-4 flex items-center">
                    <Server size={16} className="mr-2 text-indigo-400"/> Routing Identifiers
                  </h3>
                  <div className="space-y-3">
                    <div className="bg-slate-950 p-3 rounded border border-slate-800 flex justify-between items-center">
                      <span className="text-sm text-slate-400 font-mono">src_port</span>
                      <span className="font-mono text-indigo-300">44310</span>
                    </div>
                    <div className="bg-slate-950 p-3 rounded border border-slate-800 flex justify-between items-center">
                      <span className="text-sm text-slate-400 font-mono">dst_port</span>
                      <span className="font-mono text-indigo-300">80</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 mt-4 leading-relaxed">
                    Processed categorically. Not subject to affine standardization.
                  </p>
                </div>

                {/* 38 Continuous Statistics */}
                <div className="col-span-3 bg-slate-900 p-5 rounded-lg border border-slate-800 relative overflow-hidden">
                  <div className="absolute top-0 right-0 bg-slate-800 text-slate-400 text-[10px] px-2 py-1 rounded-bl-lg font-mono">1D-CNN Branch</div>
                  <h3 className="text-slate-200 font-medium mb-4 flex items-center">
                    <Activity size={16} className="mr-2 text-slate-400"/> 38 Continuous Flow Statistics
                  </h3>
                  
                  {/* Scrollable grid for all 38 stats */}
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 overflow-y-auto max-h-[400px] pr-2 custom-scrollbar">
                     {continuousStatsKeys.map((key, i) => {
                        // Let's randomly fake some being clipped just to show the UI feature
                        const isClipped = ['fwd_init_win_bytes', 'packet_IAT_max', 'total_header_bytes'].includes(key) && selectedFlow.triage === 'attack';
                        
                        return (
                          <div key={i} className={`bg-slate-950 p-3 rounded border ${isClipped ? 'border-red-900/50' : 'border-slate-800'} flex justify-between items-center group`}>
                            <span className="text-[11px] text-slate-400 font-mono truncate mr-2" title={key}>{key}</span>
                            <div className="flex items-center space-x-2">
                               {isClipped && (
                                 <span className="bg-red-500/20 text-red-400 text-[9px] px-1.5 py-0.5 rounded border border-red-500/30 flex items-center" title="Hit empirical 99.5-th percentile clip limit">
                                   <AlertTriangle size={10} className="mr-1"/> CLIP_99.5
                                 </span>
                               )}
                               <span className="font-mono text-slate-200 text-xs">{selectedFlow.stats[key]}</span>
                            </div>
                          </div>
                        )
                     })}
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* --- VIEW 3: MODEL HEALTH & GLOBAL SHAP --- */}
          {activeTab === 'health' && (
             <div className="space-y-6 animate-in fade-in duration-300">
               {/* Story 7 & Threshold: Automation Coverage & Uncertainty Calibration */}
               <div className="grid grid-cols-2 gap-6">
                 {/* System Coverage Rate */}
                 <div className="bg-slate-900 p-6 rounded-lg border border-slate-800 flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-100 flex items-center">
                        <Target size={20} className="mr-2 text-emerald-400" /> System Coverage Rate
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">Percentage of traffic auto-classified without human intervention.</p>
                    </div>
                    <div className="text-right">
                      <div className="text-4xl font-bold text-emerald-400">84.2%</div>
                      <div className="text-xs text-slate-500 mt-1 uppercase tracking-widest font-semibold">Constraint: &ge; 80.0%</div>
                    </div>
                 </div>

                 {/* Calibrated Uncertainty Threshold */}
                 <div className="bg-slate-900 p-6 rounded-lg border border-slate-800 flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-100 flex items-center">
                        <Sliders size={20} className="mr-2 text-blue-400" /> Calibrated Uncertainty Threshold
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">Minimum median confidence (λ*) to bypass Dubious Queue.</p>
                    </div>
                    <div className="text-right">
                      <div className="text-4xl font-bold text-blue-400">80.0%</div>
                      <div className="text-xs text-slate-500 mt-1 uppercase tracking-widest font-semibold">Zhang Median-First</div>
                    </div>
                 </div>
               </div>

               <div className="grid grid-cols-2 gap-6">
                 {/* Story 8: Rejection Rate By Class */}
                 <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                    <h3 className="text-slate-200 font-medium mb-1">Top Rejections to Dubious Queue</h3>
                    <p className="text-xs text-slate-400 mb-6">Attack vectors most frequently falling below median confidence threshold.</p>
                    
                    <div className="space-y-4">
                      {[
                        { name: 'attack-tcp-bypass-v1', pct: 45 },
                        { name: 'attack-udp-flood-v2', pct: 28 },
                        { name: 'suspicious', pct: 15 },
                        { name: 'attack-http-slowloris', pct: 8 },
                      ].map((cls, i) => (
                        <div key={i}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="font-mono text-amber-400">{cls.name}</span>
                            <span className="text-slate-400">{cls.pct}% of rejects</span>
                          </div>
                          <div className="w-full bg-slate-950 rounded-full h-2">
                            <div className="bg-amber-500 h-2 rounded-full" style={{ width: `${cls.pct}%` }}></div>
                          </div>
                        </div>
                      ))}
                    </div>
                 </div>

                 {/* Global SHAP View */}
                 <div className="bg-slate-900 p-5 rounded-lg border border-slate-800 flex flex-col">
                    <div className="flex justify-between items-start mb-6">
                      <div>
                        <h3 className="text-slate-200 font-medium mb-1">Global Feature Importance (SHAP)</h3>
                        <p className="text-xs text-slate-400">Macro-level drivers per granular class.</p>
                      </div>
                      <select 
                        value={selectedShapClass}
                        onChange={(e) => setSelectedShapClass(e.target.value)}
                        className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded p-1.5 focus:outline-none focus:border-blue-500 font-mono"
                      >
                        <option value="All Classes">All Classes (Aggregate)</option>
                        <option value="attack-tcp-bypass-v1">attack-tcp-bypass-v1</option>
                        <option value="attack-udp-flood-v2">attack-udp-flood-v2</option>
                        <option value="benign-http">benign-http</option>
                        <option value="suspicious">suspicious</option>
                      </select>
                    </div>
                    
                    <div className="space-y-4 flex-1">
                      {({
                        'All Classes': [
                          { name: 'dst_port (Categorical)', val: 95 },
                          { name: 'fwd_init_win_bytes', val: 82 },
                          { name: 'src_port (Categorical)', val: 75 },
                          { name: 'tot_fwd_pkts', val: 40 },
                          { name: 'flow_duration', val: 25 },
                        ],
                        'attack-tcp-bypass-v1': [
                          { name: 'fwd_init_win_bytes', val: 98 },
                          { name: 'dst_port (Categorical)', val: 85 },
                          { name: 'mean_header_bytes', val: 65 },
                          { name: 'syn_flag_percentage_in_total', val: 55 },
                          { name: 'packets_rate', val: 30 },
                        ],
                        'attack-udp-flood-v2': [
                          { name: 'packets_rate', val: 99 },
                          { name: 'flow_duration', val: 88 },
                          { name: 'fwd_mean_header_bytes', val: 70 },
                          { name: 'dst_port (Categorical)', val: 60 },
                          { name: 'packet_IAT_min', val: 45 },
                        ],
                        'benign-http': [
                          { name: 'dst_port (Categorical)', val: 96 },
                          { name: 'fwd_packets_IAT_mean', val: 72 },
                          { name: 'duration', val: 54 },
                          { name: 'fwd_total_header_bytes', val: 48 },
                          { name: 'ack_flag_percentage_in_total', val: 35 },
                        ],
                        'suspicious': [
                          { name: 'rst_flag_counts', val: 89 },
                          { name: 'src_port (Categorical)', val: 82 },
                          { name: 'packet_IAT_max', val: 76 },
                          { name: 'bwd_packets_IAT_max', val: 65 },
                          { name: 'packets_rate', val: 42 },
                        ]
                      }[selectedShapClass] || []).map((feat, i) => (
                        <div key={i} className="flex items-center">
                          <div className="w-48 font-mono text-xs text-slate-300 truncate pr-2" title={feat.name}>{feat.name}</div>
                          <div className="flex-1 bg-slate-950 rounded-r h-4 flex items-center">
                            <div className="bg-blue-500/80 h-full rounded-r transition-all duration-500" style={{ width: `${feat.val}%` }}></div>
                          </div>
                        </div>
                      ))}
                    </div>
                 </div>
               </div>
             </div>
          )}

          {/* Dummy Placeholder for Dubious Queue */}
          {activeTab === 'dubious' && (
             <div className="flex flex-col items-center justify-center h-64 text-slate-500">
                <HelpCircle size={48} className="mb-4 text-slate-600 opacity-50" />
                <p>This queue displays flows rejected by the Zhang Median-First operator.</p>
                <p className="text-sm mt-2">Currently: 4 flows pending manual review.</p>
             </div>
          )}

        </main>
      </div>
      
      {/* Scrollbar overrides for the stats grid */}
      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: #0f172a; border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #334155; border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #475569; }
      `}} />
    </div>
  );
}