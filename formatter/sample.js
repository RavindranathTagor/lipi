import { labelBlocks } from "./export.js";

// Both the figure and the table are evaluations of the example's model.
const envelope = x => Math.exp(-0.28 * x ** 2);
const displacement = (x,t) => envelope(x) * Math.cos(5*x-t);

function wave() {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 960;
  const ctx = canvas.getContext("2d");
  ctx.scale(1.6,1.6);
  const left = 58, right = 942, axis = 465;
  const xPosition = x => left+(x+4)*(right-left)/8;
  const early = "#135d64", late = "#b44320", ink = "#1a2023";
  ctx.fillStyle = "white";
  ctx.fillRect(0,0,1000,600);
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = "#ced4d4";
  ctx.setLineDash([6,6]);
  for (let x = -4; x <= 4; x++) {
    ctx.beginPath();
    ctx.moveTo(xPosition(x),120);
    ctx.lineTo(xPosition(x),axis);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Draw in temporal order. The lower edge of each trace masks earlier
  // ones so the projection stays legible even at single-column size.
  for (let i = 0; i <= 24; i++) {
    const t = (i-12)/6;
    const trace = new Path2D();
    for (let j = 0; j <= 480; j++) {
      const x = (j - 240) / 60;
      trace.lineTo(xPosition(x),168+i*6.5-123*displacement(x,t));
    }
    const below = new Path2D(trace);
    below.lineTo(right,axis);
    below.lineTo(left,axis);
    ctx.fillStyle = "white";
    ctx.fill(below);
    ctx.strokeStyle = t < 0 ? early : late;
    ctx.lineWidth = i === 24 ? 4.6 : 3.6;
    ctx.stroke(trace);
  }
  ctx.textAlign = "center";
  ctx.font = "33px 'Times New Roman'";
  ctx.fillStyle = ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(left,axis); ctx.lineTo(right,axis);
  for (let x = -4; x <= 4; x++) {
    ctx.moveTo(xPosition(x),axis);
    ctx.lineTo(xPosition(x),axis+12);
    if (x%2===0) ctx.fillText(String(x).replace("-","−"),xPosition(x),axis+49);
  }
  ctx.stroke();
  ctx.fillText("Normalized position, x",500,571);
  ctx.textAlign = "left";
  for (const [start,color,range] of [[58,early,"t < 0"],[799,late,"t ≥ 0"]]) {
    ctx.fillStyle = color;
    ctx.fillRect(start,57,50,6);
    ctx.fillStyle = ink;
    ctx.fillText(range,start+64,70);
  }
  return {role:"figure",src:canvas.toDataURL(),width:canvas.width,height:canvas.height,text:""};
}

function waveTable() {
  const value = (n,places) => n.toFixed(places).replace("-","−");
  const samples = [-2,-1,0,1,2].map(t => {
    const x = t/5;
    return [value(t,0),value(x,1),value(envelope(x),3),value(displacement(0,t),3)];
  });
  return {role:"table",text:"",userTable:true,cells:[["Time t","Crest x","G(x)","u(0, t)"],...samples]};
}

export function samplePaper() {
  function book(authors,title,publication) {
    const start = authors.length + 2;
    return {role:"reference",text:authors + ", " + title + ". " + publication + ".",
      marks:[{start,end:start+title.length,italic:true}]};
  }
  const rows = [
    ["title", "Visualizing the Motion of a Wave Packet"],
    ["author", "Anika Rao and Ellis Hart"],
    ["affiliation", "Department of Applied Physics"],
    ["abstract", "How far does a pulse travel when one of its crests moves? We examine a cosine carrier under a fixed Gaussian envelope. Over four units of normalized time, one carrier crest travels 0.8 units to the right while the envelope remains centered at the origin. A sequence of traces shows how to distinguish these two motions."],
    ["keywords", "wave packets, Gaussian envelope, phase velocity"],
    ["heading", "Introduction"],
    ["paragraph", "Waves carry information through space. A single sinusoid is useful for studying a frequency [1], but a localized signal offers a better picture of how a disturbance moves [2]. We represent that signal as a set of oscillations within a smooth envelope."],
    ["paragraph", "A natural way to track a pulse is to mark a crest in one frame and look for it in the next. This procedure measures the motion of a constant phase. It does not, by itself, tell us whether the region containing the oscillations has moved."],
    ["paragraph", "We isolate the distinction by holding the envelope fixed while varying the phase. The resulting example has a known displacement at every point, so the path read from the plot can be compared with a direct calculation."],
    ["heading", "Method"],
    ["paragraph", "Let x and t denote dimensionless position and time. We choose a Gaussian envelope G(x) = exp(−0.28x²) with a maximum value of one at the origin. The displacement is"],
    {role:"equation",text:"u(x,t)=G(x)cos(5x−t)",autoNumber:true},
    ["paragraph", "The carrier completes one cycle in a distance of 2π/5. Its central crest satisfies 5x − t = 0 and therefore advances at a constant speed of one fifth of a position unit per unit of time."],
    ["subheading", "Sampling the Carrier"],
    ["paragraph", "We divide the interval from −4 to 4 into 480 equal steps. Each carrier cycle spans about 75 sample intervals. At both boundaries the envelope falls to about 1.1% of its value at the center, leaving the outer oscillations barely visible."],
    ["paragraph", "Between successive traces the crest travels two grid intervals. We can therefore follow the same phase at each step without interpolating between samples."],
    ["subheading", "Separating the Traces"],
    ["paragraph", "We evaluate 25 traces at equal intervals from t = −2 to t = 2. A vertical offset separates consecutive traces in Fig. 1. Each trace shares the same horizontal scale. The offset serves only to separate the curves and is excluded from the calculations in Table I."],
    ["heading", "Observations"],
    wave(),
    ["caption", "Fig. 1. Wave profiles from earliest (back) to latest (front). The change in color marks the instant the carrier crest crosses the origin."],
    ["paragraph", "Table I compares two locations. The middle columns follow the carrier crest at x = t/5. The last column gives the displacement at the fixed origin."],
    ["caption","TABLE I. Values Along the Carrier Crest and at the Origin"],
    waveTable(),
    ["paragraph", "At t = 0, the crest and the envelope maximum coincide. At t = 2, the crest has moved to x = 0.4, where the envelope still exceeds 95% of its peak value. Meanwhile, the displacement at the origin has changed sign. A sensor at the origin gives the same reading at t = −2 and t = 2. These two readings alone cannot reveal the direction of travel."],
    ["heading", "Conclusion"],
    ["paragraph", "The moving crest and the stationary envelope give different answers to the same tracking question. A measurement of pulse motion must specify which feature of the waveform is being followed."],
    ["heading", "Acknowledgment"],
    ["paragraph", "This sample uses fictional authors. The plot and table are calculated from the stated model."],
    ["heading","References"],
    book("A. P. French","Vibrations and Waves","CRC Press, 1971"),
    book("D. Fleisch and L. Kinnaman","A Student’s Guide to Waves","Cambridge University Press, 2015")
  ];
  return labelBlocks(rows.map((r,i) => ({id:"b" + i, ...(Array.isArray(r) ? {role:r[0], text:r[1]} : r)})));
}
