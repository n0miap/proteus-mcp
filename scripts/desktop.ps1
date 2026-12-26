param([string]$Request,[switch]$Persistent,[int]$ParentPid=0)
$ErrorActionPreference = 'Stop'
$ProgressPreference='SilentlyContinue'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing,System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class DesktopNative {
 [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
 public static int ClickGuardMs(int x,int y,string button,int previousX,int previousY,string previousButton,int elapsed,int width,int height,int doubleTime) {
  if(button!=previousButton||Math.Abs(x-previousX)>width/2||Math.Abs(y-previousY)>height/2)return 0;
  return Math.Max(0,doubleTime+1-elapsed);
 }
 public static void WatchParent(int pid) {
  var parent=System.Diagnostics.Process.GetProcessById(pid);
  var thread=new System.Threading.Thread(()=>{try{parent.WaitForExit();}catch{}finally{Environment.Exit(0);}});
  thread.IsBackground=true;thread.Start();
 }
 [DllImport("user32.dll",SetLastError=true)] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 public static bool IsBlack(System.Drawing.Bitmap bitmap) {
  var rect=new System.Drawing.Rectangle(0,0,bitmap.Width,bitmap.Height);
  var data=bitmap.LockBits(rect,System.Drawing.Imaging.ImageLockMode.ReadOnly,System.Drawing.Imaging.PixelFormat.Format32bppArgb);
  try {
   var row=new byte[bitmap.Width*4];
   for(int y=0;y<bitmap.Height;y++) {
    Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),row,0,row.Length);
    for(int x=0;x<row.Length;x+=4)if(row[x]!=0||row[x+1]!=0||row[x+2]!=0)return false;
   }
   return true;
  }finally{bitmap.UnlockBits(data);}
 }
 [DllImport("user32.dll",SetLastError=true)] public static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool IsProcessDPIAware();
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,string l,uint f,uint t,out IntPtr result);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="SendMessageTimeoutW")] public static extern IntPtr SendMessageRead(IntPtr h,uint m,IntPtr w,StringBuilder l,uint f,uint t,out IntPtr result);
 [DllImport("user32.dll",EntryPoint="SendMessageTimeoutW")] public static extern IntPtr SendMessageRaw(IntPtr h,uint m,IntPtr w,IntPtr l,uint f,uint t,out IntPtr result);
 [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr h);
 [DllImport("user32.dll")] public static extern int GetMenuItemCount(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetSubMenu(IntPtr h,int p);
 [DllImport("user32.dll")] public static extern uint GetMenuItemID(IntPtr h,int p);
 [DllImport("user32.dll")] public static extern uint GetMenuState(IntPtr h,uint p,uint f);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetMenuString(IntPtr h,uint p,StringBuilder b,int max,uint f);
 public static string ReadText(IntPtr h) { var b=new StringBuilder(32768); IntPtr r; SendMessageRead(h,13,(IntPtr)b.Capacity,b,2,2000,out r); return b.ToString(); }
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent,IntPtr child);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int size);
 delegate bool WindowVisitor(IntPtr h,IntPtr param);
 [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor visit,IntPtr param);
 // Count top-level dialogs only. The common file dialog embeds native #32770
 // panels; UIA checks the active dialog's descendants separately below.
 [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h,uint flags);
 public static IntPtr ExportDialog(uint pid) {
  IntPtr result=IntPtr.Zero;
  int count=0;
  var name=new StringBuilder(64);
  WindowVisitor check=delegate(IntPtr h,IntPtr unused) {
   uint owner;
   GetWindowThreadProcessId(h,out owner);
   if(owner==pid && IsWindowVisible(h) && IsWindowEnabled(h) &&
      GetClassName(h,name,name.Capacity)>0 && name.ToString()=="#32770") {
    result=h;
    count++;
   }
   return true;
  };
  bool complete=EnumWindows(check,IntPtr.Zero);
  // Proteus can report the active radio button. GA_ROOT follows parents, not owners.
  IntPtr active=GetForegroundWindow();
  return complete && count==1 && (result==active ||
   (IsChild(result,active) && GetAncestor(active,2)==result)) ? result : IntPtr.Zero;
 }
 [StructLayout(LayoutKind.Sequential)] struct Key { public ushort vk,scan; public uint flags,time; public UIntPtr extra; }
 [StructLayout(LayoutKind.Sequential)] struct Mouse { public int x,y; public uint data,flags,time; public UIntPtr extra; }
 [StructLayout(LayoutKind.Explicit)] struct Payload { [FieldOffset(0)] public Key key; [FieldOffset(0)] public Mouse mouse; }
 [StructLayout(LayoutKind.Sequential)] struct Input { public uint type; public Payload payload; }
 [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] events,int size);
 public static void EnterModel(string model) {
  var events=new Input[model.Length*2];
  for(int i=0;i<events.Length;i++) {
   events[i].type=1;
   events[i].payload.key.scan=model[i/2];
   events[i].payload.key.flags=(uint)(4+2*(i%2)); // Unicode down/up
  }
  if(SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Input)))!=events.Length)
   throw new InvalidOperationException("Incomplete device input; inspect before continuing");
 }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h,StringBuilder text,int size);
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool GetClipCursor(out RECT r);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
 public struct POINT { public int X,Y; public POINT(int x,int y){X=x;Y=y;} }
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,UIntPtr e);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a,uint b,bool attach);
 [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
 public struct RECT { public int Left,Top,Right,Bottom; }
 public static System.Drawing.Bitmap CropBitmap(System.Drawing.Bitmap src,int x,int y,int w,int h) {
  int cx=Math.Max(0,Math.Min(x,src.Width-1));
  int cy=Math.Max(0,Math.Min(y,src.Height-1));
  int cw=Math.Max(1,Math.Min(w,src.Width-cx));
  int ch=Math.Max(1,Math.Min(h,src.Height-cy));
  var rect=new System.Drawing.Rectangle(cx,cy,cw,ch);
  return src.Clone(rect,src.PixelFormat);
 }
 public static System.Collections.Generic.Dictionary<string,object> ScanCanvas(
   System.Drawing.Bitmap bmp,int rx,int ry,int rw,int rh,
   int[] scanX,int[] scanY,bool findBoxes,bool findDots) {
  int x0=Math.Max(0,Math.Min(rx,bmp.Width-1));
  int y0=Math.Max(0,Math.Min(ry,bmp.Height-1));
  int x1=x0+Math.Min(bmp.Width-x0,Math.Max(1,rw));
  int y1=y0+Math.Min(bmp.Height-y0,Math.Max(1,rh));
  var rect=new System.Drawing.Rectangle(0,0,bmp.Width,bmp.Height);
  var data=bmp.LockBits(rect,System.Drawing.Imaging.ImageLockMode.ReadOnly,System.Drawing.Imaging.PixelFormat.Format32bppArgb);
  var result=new System.Collections.Generic.Dictionary<string,object>();
  result["clampedRegion"]=new System.Collections.Generic.Dictionary<string,int>{{"x",x0},{"y",y0},{"width",x1-x0},{"height",y1-y0}};
  try {
   int stride=data.Stride;
   var buf=new byte[stride*bmp.Height];
   Marshal.Copy(data.Scan0,buf,0,buf.Length);
   // 1. Wire scan lines (Proteus dark-green wires: R<=15, G=45..95, B<=15)
   var wiresX=new System.Collections.Generic.Dictionary<string,System.Collections.Generic.List<int>>();
   if(scanX!=null) {
    foreach(int sx in scanX) {
     if(sx<0||sx>=bmp.Width) continue;
     var runs=new System.Collections.Generic.List<int>();
     bool inRun=false; int start=0;
     for(int y=y0;y<y1;y++) {
      int idx=y*stride+sx*4;
      byte b=buf[idx],g=buf[idx+1],r=buf[idx+2];
      bool isG=(r<=15 && g>=45 && g<=95 && b<=15);
      if(isG && !inRun){inRun=true;start=y;}
      else if(!isG && inRun){inRun=false;runs.Add((start+y-1)/2);}
     }
     if(inRun) runs.Add((start+y1-1)/2);
     wiresX[sx.ToString()]=runs;
    }
   }
   var wiresY=new System.Collections.Generic.Dictionary<string,System.Collections.Generic.List<int>>();
   if(scanY!=null) {
    foreach(int sy in scanY) {
     if(sy<0||sy>=bmp.Height) continue;
     var runs=new System.Collections.Generic.List<int>();
     bool inRun=false; int start=0;
     for(int x=x0;x<x1;x++) {
      int idx=sy*stride+x*4;
      byte b=buf[idx],g=buf[idx+1],r=buf[idx+2];
      bool isG=(r<=15 && g>=45 && g<=95 && b<=15);
      if(isG && !inRun){inRun=true;start=x;}
      else if(!isG && inRun){inRun=false;runs.Add((start+x-1)/2);}
     }
     if(inRun) runs.Add((start+x1-1)/2);
     wiresY[sy.ToString()]=runs;
    }
   }
   result["wires"]=new System.Collections.Generic.Dictionary<string,object>{{"verticalScans",wiresX},{"horizontalScans",wiresY}};
   // 2. Simulation logic dot detector (Red=HIGH, Blue=LOW, Yellow=CONTENTION, Gray=Hi-Z)
   if(findDots) {
    int rw2=x1-x0, rh2=y1-y0;
    var tag=new byte[rw2*rh2]; // 1=red,2=blue,3=yellow,4=gray
    for(int y=y0;y<y1;y++) {
     int rowOff=y*stride, tRow=(y-y0)*rw2;
     for(int x=x0;x<x1;x++) {
      int idx=rowOff+x*4;
      byte b=buf[idx],g=buf[idx+1],r=buf[idx+2];
      if(r>200 && g>200 && b<60) tag[tRow+(x-x0)]=3;
      else if(r>210 && g<40 && b<40) tag[tRow+(x-x0)]=1;
      else if(b>210 && r<40 && g<40) tag[tRow+(x-x0)]=2;
      else if(r>=118 && r<=142 && Math.Abs(r-g)<=4 && Math.Abs(g-b)<=4) tag[tRow+(x-x0)]=4;
     }
    }
    var visited=new bool[rw2*rh2];
    int cRed=0,cBlue=0,cYellow=0,cGray=0;
    var yellows=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,int>>();
    var grays=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,int>>();
    var q=new System.Collections.Generic.Queue<int>();
    for(int py=0;py<rh2;py++) {
     for(int px=0;px<rw2;px++) {
      int p=py*rw2+px;
      byte t=tag[p];
      if(t==0||visited[p]) continue;
      int minX=px,maxX=px,minY=py,maxY=py,cnt=0;
      visited[p]=true; q.Enqueue(p);
      while(q.Count>0) {
       int cur=q.Dequeue(); cnt++;
       int cx=cur%rw2, cy=cur/rw2;
       if(cx<minX)minX=cx; if(cx>maxX)maxX=cx; if(cy<minY)minY=cy; if(cy>maxY)maxY=cy;
       if(cx>0 && !visited[cur-1] && tag[cur-1]==t){visited[cur-1]=true;q.Enqueue(cur-1);}
       if(cx+1<rw2 && !visited[cur+1] && tag[cur+1]==t){visited[cur+1]=true;q.Enqueue(cur+1);}
       if(cy>0 && !visited[cur-rw2] && tag[cur-rw2]==t){visited[cur-rw2]=true;q.Enqueue(cur-rw2);}
       if(cy+1<rh2 && !visited[cur+rw2] && tag[cur+rw2]==t){visited[cur+rw2]=true;q.Enqueue(cur+rw2);}
      }
      int bw=maxX-minX+1, bh=maxY-minY+1;
      // Logic pin dots are compact square blobs ~3..10px (exclude 1px grid lines or large UI blocks)
      if(bw>=3 && bw<=11 && bh>=3 && bh<=11 && cnt>=6 && cnt<=95 && Math.Abs(bw-bh)<=3) {
       int cx=x0+(minX+maxX)/2, cy=y0+(minY+maxY)/2;
       if(t==1) cRed++;
       else if(t==2) cBlue++;
       else if(t==3){cYellow++; if(yellows.Count<30) yellows.Add(new System.Collections.Generic.Dictionary<string,int>{{"x",cx},{"y",cy}});}
       else if(t==4){cGray++; if(grays.Count<40) grays.Add(new System.Collections.Generic.Dictionary<string,int>{{"x",cx},{"y",cy}});}
      }
     }
    }
    result["logicDots"]=new System.Collections.Generic.Dictionary<string,object>{
     {"redHigh",cRed},{"blueLow",cBlue},{"grayHiZ",cGray},{"yellowContention",cYellow},
     {"contentionPoints",yellows},{"hiZPoints",grays}
    };
   }
   // 3. IC rectangle detector (Proteus dark-red component outlines R=110..150, G<=15, B<=15)
   if(findBoxes) {
    var boxes=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,int>>();
    var seen=new System.Collections.Generic.HashSet<string>();
    for(int y=y0;y<y1-20;y++) {
     int rowOff=y*stride;
     int x=x0;
     while(x<x1-20) {
      int idx=rowOff+x*4;
      if(buf[idx+2]>=110 && buf[idx+2]<=150 && buf[idx+1]<=15 && buf[idx]<=15) {
       int ex=x;
       while(ex<x1 && buf[rowOff+ex*4+2]>=110 && buf[rowOff+ex*4+2]<=150 && buf[rowOff+ex*4+1]<=15 && buf[rowOff+ex*4]<=15) ex++;
       int w=ex-x;
       if(w>=24 && w<=220) {
        // Check vertical left & right edges downward
        int ey=y;
        while(ey<y1) {
         int li=ey*stride+x*4, ri=ey*stride+(ex-1)*4;
         bool lOk=(buf[li+2]>=110 && buf[li+2]<=150 && buf[li+1]<=15 && buf[li]<=15);
         bool rOk=(buf[ri+2]>=110 && buf[ri+2]<=150 && buf[ri+1]<=15 && buf[ri]<=15);
         if(!lOk||!rOk) break;
         ey++;
        }
        int h=ey-y;
        if(h>=24 && h<=320) {
         string key=(x/8)+":"+(y/8)+":"+(w/8)+":"+(h/8);
         if(seen.Add(key) && boxes.Count<60) {
          boxes.Add(new System.Collections.Generic.Dictionary<string,int>{
           {"x",x},{"y",y},{"width",w},{"height",h},{"centerX",x+w/2},{"centerY",y+h/2}
          });
         }
        }
       }
       x=ex+1;
      } else x++;
     }
    }
    result["icBoxes"]=boxes;
   }
  } finally {bmp.UnlockBits(data);}
  return result;
 }
}
'@
$dpiAware=$false
try {$dpiAware=[DesktopNative]::SetProcessDpiAwarenessContext([IntPtr](-4))}catch{}
if(!$dpiAware){try {$dpiAware=[DesktopNative]::SetProcessDPIAware()}catch{}}
$dpiAware=[DesktopNative]::IsProcessDPIAware()
if($Persistent -and $ParentPid -gt 0){[DesktopNative]::WatchParent($ParentPid)}
function Wait-DesktopIdle($proc,[int]$minimum,[int]$maximum=0) {
 $timer=[Diagnostics.Stopwatch]::StartNew()
 if($maximum -lt $minimum){$maximum=$minimum}
 $supported=$true;$idle=$false
 do {
  if($supported){try{$idle=$proc.WaitForInputIdle(0)}catch{$supported=$false}}
  $elapsed=$timer.ElapsedMilliseconds
  if($elapsed -ge $minimum -and ($idle -or !$supported -or $elapsed -ge $maximum)){break}
  Start-Sleep -Milliseconds ([Math]::Max(1,[Math]::Min(10,$maximum-$elapsed)))
 }while($true)
}
function Wait-DesktopForeground([int]$target,[int]$timeout) {
 $clock=[Diagnostics.Stopwatch]::StartNew();[uint32]$found=0
 do {
  [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$found)
  if($found -eq $target -or $clock.ElapsedMilliseconds -ge $timeout){return $found}
  Start-Sleep -Milliseconds 10
 }while($true)
}
function Get-DesktopSteps($r) {
 $steps=@(if($r.action -eq 'batch'){$r.actions}else{$r})
 if($steps.Count -lt 1 -or $steps.Count -gt 40){throw 'Expected 1..40 actions'}
 return ,$steps
}
function Invoke-DesktopRequest($r) {
 if($r.action -eq 'array_probe'){
  if($r.empty){'[]'}elseif($r.text){ConvertTo-Json -InputObject @(@{name=$r.text}) -Compress}else{'[{"name":"中文"}]'};return
 }
 if($r.action -in @('click','batch') -and $r.dryRun){
  $steps=Get-DesktopSteps $r
  @{count=$steps.Count;inputSent=$false;verified=$false}|ConvertTo-Json -Compress;return
 }
 if($r.action -eq 'guard_probe'){
  @{waitMs=[DesktopNative]::ClickGuardMs($r.x,$r.y,$r.button,$r.previousX,$r.previousY,$r.previousButton,$r.elapsed,$r.width,$r.height,$r.doubleTime)}|ConvertTo-Json -Compress;return
 }

if($r.action -eq 'black_probe'){
 $bmp=[Drawing.Bitmap]::new(32,32)
 try{$black=[DesktopNative]::IsBlack($bmp);$bmp.SetPixel(31,31,[Drawing.Color]::White);@{black=$black;nonBlack=[DesktopNative]::IsBlack($bmp)}|ConvertTo-Json -Compress}finally{$bmp.Dispose()}
 return
}
if($r.action -eq 'scan_probe'){
 $bmp=[Drawing.Bitmap]::new(120,120)
 $g=[Drawing.Graphics]::FromImage($bmp)
 try {
  $g.Clear([Drawing.Color]::White)
  # 1px odd-row dark-red IC box at (10,11) 30x30
  $penRed=[Drawing.Pen]::new([Drawing.Color]::FromArgb(128,0,0),1)
  $g.DrawRectangle($penRed,10,11,30,30)
  $penRed.Dispose()
  # Dark-green wire at y=25 from x=41..80
  $penWire=[Drawing.Pen]::new([Drawing.Color]::FromArgb(0,64,0),1)
  $g.DrawLine($penWire,41,25,80,25)
  $penWire.Dispose()
  # Large >200px gray block (must NOT create false-positive grayHiZ shards)
  $brGray=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(128,128,128))
  $g.FillRectangle($brGray,60,60,30,30)
  $brGray.Dispose()
  # 5x5 yellow contention dot at (50,23)
  $brYel=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(255,255,0))
  $g.FillRectangle($brYel,48,23,5,5)
  $brYel.Dispose()
  $scan=[DesktopNative]::ScanCanvas($bmp,0,0,120,120,[int[]]@(60),$null,$true,$true)
  $scan | ConvertTo-Json -Depth 8 -Compress
 } finally {$g.Dispose();$bmp.Dispose()}
 return
}
if($r.action -eq 'dpi_probe'){
 @{dpiAware=$dpiAware;width=[Windows.Forms.Screen]::PrimaryScreen.Bounds.Width;height=[Windows.Forms.Screen]::PrimaryScreen.Bounds.Height}|ConvertTo-Json -Compress
 return
}
$mutex = [Threading.Mutex]::new($false,'Local\KeilProteusMcpDesktop')
$locked = $false
try {
 try { $locked = $mutex.WaitOne(15000) } catch [Threading.AbandonedMutexException] { $locked=$true }
 if (!$locked) { throw 'Desktop busy: another MCP is operating the UI.' }
 if($r.action -eq 'mutex_probe'){@{acquired=$true;pid=$PID}|ConvertTo-Json -Compress;return}
 $processName = if ($r.app -eq 'keil') {'UV4'} else {'PDS'}
 $procs = @(Get-Process -Name $processName -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0})
 if ($r.pid) { $procs = @($procs | Where-Object Id -eq $r.pid) }
 if ($procs.Count -ne 1) { throw "Expected one visible $processName window; found $($procs.Count). Specify pid if multiple." }
 $proc = $procs[0]; $h = $proc.MainWindowHandle
 $pc=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$proc.Id)
 $top=[Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,$pc)
 $main=@($top | Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::Window} | Sort-Object { $_.Current.BoundingRectangle.Width * $_.Current.BoundingRectangle.Height } -Descending)
 if($main.Count -gt 0){$h=[IntPtr]$main[0].Current.NativeWindowHandle}
 if([DesktopNative]::IsIconic($h)){[void][DesktopNative]::ShowWindow($h,9)}
 if ($r.action -ne 'inspect') {
  if($r.maximize){[void][DesktopNative]::ShowWindow($h,3)}
  [uint32]$fp=0
  $ft=[DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$fp)
  $ct=[DesktopNative]::GetCurrentThreadId()
  # Do not steal focus from an active file dialog owned by this process.
  if($fp -ne $proc.Id){
   try {
    [void][DesktopNative]::AttachThreadInput($ct,$ft,$true)
    [void][DesktopNative]::BringWindowToTop($h)
    [void][DesktopNative]::SetForegroundWindow($h)
   } finally {[void][DesktopNative]::AttachThreadInput($ct,$ft,$false)}
  }
  [uint32]$foregroundPid=Wait-DesktopForeground $proc.Id 200
  if ($foregroundPid -ne $proc.Id) {
   $ws=New-Object -ComObject WScript.Shell
   for($attempt=0;$attempt -lt 3 -and $foregroundPid -ne $proc.Id;$attempt++){
    [void]$ws.AppActivate([int]$proc.Id)
    [void][DesktopNative]::SetForegroundWindow($h)
    $foregroundPid=Wait-DesktopForeground $proc.Id 250
   }
   [void][Runtime.InteropServices.Marshal]::ReleaseComObject($ws)
  }
  if ($foregroundPid -ne $proc.Id) { throw "Cannot verify foreground application (wanted $($proc.Id), found $foregroundPid); no input sent." }
 }
 $root = if($main.Count){$main[0]}else{[Windows.Automation.AutomationElement]::FromHandle($h)}
 if($r.action -eq 'pick_input'){
  if($r.app -ne 'proteus' -or !$r.pid -or $r.device -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}\z'){throw 'Invalid device name or pid'}
  function Assert-Picker {
   $active=[DesktopNative]::GetForegroundWindow()
   [uint32]$owner=0
   [void][DesktopNative]::GetWindowThreadProcessId($active,[ref]$owner)
   $caption=[Text.StringBuilder]::new(128)
   [void][DesktopNative]::GetWindowText($active,$caption,128)
   if($owner -ne $proc.Id -or $active -eq $h -or $caption.ToString() -ne 'Pick Devices' -or $root.Current.IsEnabled){throw 'Pick Devices is not the active modal dialog; inspect before continuing'}
  }
  # Qt exposes the window before the search edit has keyboard focus.
  Wait-DesktopIdle $proc 550 1200
  Assert-Picker
  [Windows.Forms.SendKeys]::SendWait('^a')
  Assert-Picker
  # Qt misreads a Unicode hyphen followed by a letter; send a physical minus instead.
  foreach($ch in $r.device.ToCharArray()){
   Assert-Picker
   if($ch -eq '-'){[Windows.Forms.SendKeys]::SendWait('-')}
   else{[DesktopNative]::EnterModel([string]$ch)}
   Start-Sleep -Milliseconds 35
  }
  # Short queries such as RES populate thousands of Qt results asynchronously.
  $searchMs=if($r.device.Length -le 4){2100}else{1000}
  Wait-DesktopIdle $proc $searchMs ($searchMs+600)
  Assert-Picker
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
  # Let Qt finish closing before UIA enumerates its short-lived sibling windows.
  $closing=[Diagnostics.Stopwatch]::StartNew()
  while(![DesktopNative]::IsWindowEnabled($h) -and $closing.ElapsedMilliseconds -lt 750){
   Start-Sleep -Milliseconds 20
  }
  '{"inputSent":true,"verified":false}';return
 }
 $exportControl=$r.action -in @('invoke','set_value','click_control') -and $r.scope -eq 'export'
 if ($r.action -in @('inspect','invoke','set_value','click_control')) {
 # Include owned dialogs. Re-enumerate after focus changes, not for screenshots/clicks.
 $windows = if($exportControl){
  $opening=[Diagnostics.Stopwatch]::StartNew()
  do {
   $modal=[DesktopNative]::ExportDialog($proc.Id)
   if($modal -ne [IntPtr]::Zero){break}
   Start-Sleep -Milliseconds 25
  }while($opening.ElapsedMilliseconds -lt 800)
  if($modal -eq [IntPtr]::Zero){throw "Expected exactly one foreground netlist dialog for control $($r.automationId)"}
  [Windows.Automation.AutomationElement]::FromHandle($modal)
 }elseif ($r.action -eq 'inspect') {$top} else {
  [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,$pc)
 }
 $all = [Collections.Generic.List[object]]::new()
 # Cache the inspection fields in one UIA request per window traversal.
 $cache=[Windows.Automation.CacheRequest]::new()
 $fields=@('Name','AutomationId','ControlType','ClassName','IsEnabled','IsOffscreen')
 if($r.action -eq 'inspect'){$fields+=@('BoundingRectangle','NativeWindowHandle','IsValuePatternAvailable')}
 foreach($propertyName in $fields){
  $cache.Add([Windows.Automation.AutomationElement]::("${propertyName}Property"))
 }
 $cache.TreeScope=[Windows.Automation.TreeScope]::Element
 $filter=[Windows.Automation.Condition]::TrueCondition
 if($exportControl -or ($r.action -eq 'inspect' -and $r.scope -in @('dialogs','export','devices'))){
  $classes=@('#32770')
  if($r.scope -eq 'export'){$classes+=@('Button','Edit')}
  $filters=@(foreach($cls in $classes){
   [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,$cls)
  })
  if($r.scope -eq 'devices'){
   $filters+=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
  }
  $filter=if($filters.Count -eq 1){$filters[0]}else{[Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]$filters)}
 }elseif($r.action -in @('invoke','set_value','click_control') -and $r.class){
  $filter=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,[string]$r.class,[Windows.Automation.PropertyConditionFlags]::IgnoreCase)
 }
 $cacheScope=$cache.Activate()
 try {
  foreach ($win in $windows) {
   $all.Add($win.GetUpdatedCache($cache))
   $desc=$win.FindAll([Windows.Automation.TreeScope]::Descendants,$filter)
   foreach ($el in $desc) {
    if ($all.Count -ge 1600) {
     if ($r.action -ne 'inspect' -or $r.scope) {throw 'Control limit exceeded; cannot establish selector uniqueness'}
     break
    }
    $all.Add($el)
   }
  }
 }finally{$cacheScope.Dispose()}
 }
 $winTitle=$root.Current.Name
 if([string]::IsNullOrEmpty($winTitle)){
  $tb=[Text.StringBuilder]::new(512);[void][DesktopNative]::GetWindowText($h,$tb,512);$winTitle=$tb.ToString()
 }
 $rect = [DesktopNative+RECT]::new(); [void][DesktopNative]::GetWindowRect($h,[ref]$rect)
 switch ($r.action) {
  'inspect' {
   $items = [Collections.Generic.List[object]]::new(); $i=0
   foreach ($el in $all) {
    try {
     $c=$el.Cached; $v=$null; $pat=$null
     if($c.BoundingRectangle.IsEmpty){continue}
     if($c.ClassName -eq 'Edit' -and $c.NativeWindowHandle){$v=[DesktopNative]::ReadText([IntPtr]$c.NativeWindowHandle)}
     elseif($el.GetCachedPropertyValue([Windows.Automation.AutomationElement]::IsValuePatternAvailableProperty) -eq $true -and $el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pat)) {$v=$pat.Current.Value}
     $items.Add(@{id=$i;name=$c.Name;automationId=$c.AutomationId;type=$c.ControlType.ProgrammaticName;class=$c.ClassName;enabled=$c.IsEnabled;offscreen=$c.IsOffscreen;value=$v;x=$c.BoundingRectangle.X;y=$c.BoundingRectangle.Y;width=$c.BoundingRectangle.Width;height=$c.BoundingRectangle.Height})
    } catch {if($r.scope){throw}}
    $i++
   }
   @{pid=$proc.Id;title=$winTitle;bounds=@{x=$rect.Left;y=$rect.Top;width=$rect.Right-$rect.Left;height=$rect.Bottom-$rect.Top};controls=$items} | ConvertTo-Json -Depth 8 -Compress
  }
  'screenshot' {
   Wait-DesktopIdle $proc 20 200
   $w=$rect.Right-$rect.Left; $height=$rect.Bottom-$rect.Top
   if ($w -le 0 -or $height -le 0) {throw 'Invalid window bounds'}
   $bmp=[Drawing.Bitmap]::new($w,$height); $g=[Drawing.Graphics]::FromImage($bmp)
   $capture='screen_pixels_may_be_occluded'
   try {
    $printed=$false
    if($r.captureMode -eq 'window'){
     $dc=$g.GetHdc()
     try{$printed=[DesktopNative]::PrintWindow($h,$dc,2)}finally{$g.ReleaseHdc($dc)}
     if($printed){$printed= ![DesktopNative]::IsBlack($bmp)}
     $capture=if($printed){'window_printwindow'}else{'screen_fallback_printwindow_failed_or_black'}
    }
    if(!$printed){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
    if($r.crop){
     $cropped=[DesktopNative]::CropBitmap($bmp,[int]$r.crop.x,[int]$r.crop.y,[int]$r.crop.width,[int]$r.crop.height)
     try{$cropped.Save($r.output,[Drawing.Imaging.ImageFormat]::Png)}finally{$cropped.Dispose()}
    }else{
     $bmp.Save($r.output,[Drawing.Imaging.ImageFormat]::Png)
    }
   } finally {$g.Dispose();$bmp.Dispose()}
   $out=@{path=$r.output;pid=$proc.Id;title=$winTitle;bounds=@{x=$rect.Left;y=$rect.Top;width=$w;height=$height};dpiAware=$dpiAware;capture=$capture}
   if($r.crop){$out.crop=$r.crop}
   $out | ConvertTo-Json -Depth 6 -Compress
  }
  'scan_canvas' {
   Wait-DesktopIdle $proc 15 150
   $w=$rect.Right-$rect.Left; $height=$rect.Bottom-$rect.Top
   if ($w -le 0 -or $height -le 0) {throw 'Invalid window bounds'}
   $bmp=[Drawing.Bitmap]::new($w,$height); $g=[Drawing.Graphics]::FromImage($bmp)
   $capture='screen_pixels_may_be_occluded'
   try {
    $printed=$false
    if($r.captureMode -ne 'screen'){
     $dc=$g.GetHdc()
     try{$printed=[DesktopNative]::PrintWindow($h,$dc,2)}finally{$g.ReleaseHdc($dc)}
     if($printed){$printed= ![DesktopNative]::IsBlack($bmp)}
     $capture=if($printed){'window_printwindow'}else{'screen_fallback_printwindow_failed_or_black'}
    }
    if(!$printed){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
    $rx=if($r.region){[int]$r.region.x}else{163}
    $ry=if($r.region){[int]$r.region.y}else{130}
    $rw=if($r.region){[int]$r.region.width}else{[Math]::Max(1,$w-167)}
    $rh=if($r.region){[int]$r.region.height}else{[Math]::Max(1,$height-184)}
    [int[]]$sx=if($null -ne $r.scanX){@($r.scanX | ForEach-Object {[int]$_})}else{$null}
    [int[]]$sy=if($null -ne $r.scanY){@($r.scanY | ForEach-Object {[int]$_})}else{$null}
    $findBoxes=($r.icBoxes -ne $false)
    $findDots=($r.logicDots -ne $false)
    $scan=[DesktopNative]::ScanCanvas($bmp,$rx,$ry,$rw,$rh,$sx,$sy,$findBoxes,$findDots)
    if($r.output){
     $cropped=[DesktopNative]::CropBitmap($bmp,$rx,$ry,$rw,$rh)
     try{$cropped.Save($r.output,[Drawing.Imaging.ImageFormat]::Png)}finally{$cropped.Dispose()}
    }
   } finally {$g.Dispose();$bmp.Dispose()}
   $clip=[DesktopNative+RECT]::new(); [void][DesktopNative]::GetClipCursor([ref]$clip)
   $out=@{
    pid=$proc.Id;title=$winTitle;
    bounds=@{x=$rect.Left;y=$rect.Top;width=$w;height=$height};
    region=$scan['clampedRegion'];
    capture=$capture;dpiAware=$dpiAware;
    clipRect=@{left=$clip.Left;top=$clip.Top;right=$clip.Right;bottom=$clip.Bottom};
    wires=$scan['wires'];
    icBoxes=$scan['icBoxes'];
    logicDots=$scan['logicDots']
   }
   if($r.output){$out.path=$r.output}
   $out | ConvertTo-Json -Depth 8 -Compress
  }
  {$_ -in 'click','batch'} {
   $steps=Get-DesktopSteps $r
   if($r.action -eq 'batch' -and $null -ne $r.settleMs -and ([int]$r.settleMs -lt 20 -or [int]$r.settleMs -gt 1000)){throw 'Invalid settleMs'}
   $allowDialog=[bool]$r.allowDialog
   $completed=0;$previousClick=$null
   $batchClock=[Diagnostics.Stopwatch]::StartNew()
   try { foreach($step in $steps){
   if($r.action -eq 'batch' -and $batchClock.ElapsedMilliseconds -gt 28000){throw 'Batch time budget reached; inspect partial result'}
   $kind=if($step.kind){[string]$step.kind}else{'click'}
   # Wait before input, then recheck all safety conditions after waiting.
   if($previousClick -and $kind -eq 'click'){
    $button=if($step.button -eq 'right'){'right'}else{'left'}
    $guard=[DesktopNative]::ClickGuardMs([int]$step.x,[int]$step.y,$button,$previousClick.x,$previousClick.y,$previousClick.button,[int]($batchClock.ElapsedMilliseconds-$previousClick.time),[DesktopNative]::GetSystemMetrics(36),[DesktopNative]::GetSystemMetrics(37),[Windows.Forms.SystemInformation]::DoubleClickTime)
    if($guard -gt 0){Wait-DesktopIdle $proc $guard}
   }
   [void][DesktopNative]::GetWindowRect($h,[ref]$rect)
   if ($r.expectedX -ne $rect.Left -or $r.expectedY -ne $rect.Top -or $r.expectedWidth -ne ($rect.Right-$rect.Left) -or $r.expectedHeight -ne ($rect.Bottom-$rect.Top)) {throw 'Window moved since screenshot; capture again.'}
   [uint32]$activePid=0
   [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$activePid)
   if($activePid -ne $proc.Id){throw 'Target application lost focus'}
   if(!$allowDialog -and $kind -notin @('escape','wait') -and ![Windows.Automation.AutomationElement]::FromHandle($h).Current.IsEnabled){throw 'Modal dialog opened; inspect before continuing'}
   if($kind -eq 'escape'){
    [Windows.Forms.SendKeys]::SendWait('{ESC}')
   }elseif($kind -eq 'wait'){
    $ms=[Math]::Max(10,[Math]::Min(3000,[int]$step.ms))
    Start-Sleep -Milliseconds $ms
   }elseif($kind -eq 'key'){
    [Windows.Forms.SendKeys]::SendWait([string]$step.keys)
   }elseif($kind -eq 'type'){
    $escaped=([string]$step.text -replace '([+^%~(){}\[\]])','{$1}')
    [Windows.Forms.SendKeys]::SendWait($escaped)
   }elseif($kind -eq 'drag'){
    $wW=$rect.Right-$rect.Left; $wH=$rect.Bottom-$rect.Top
    if($step.x -lt 0 -or $step.y -lt 0 -or $step.x -ge $wW -or $step.y -ge $wH -or $step.toX -lt 0 -or $step.toY -lt 0 -or $step.toX -ge $wW -or $step.toY -ge $wH){throw 'Coordinates outside application window'}
    $p0=[DesktopNative+POINT]::new($rect.Left+[int]$step.x,$rect.Top+[int]$step.y)
    $p1=[DesktopNative+POINT]::new($rect.Left+[int]$step.toX,$rect.Top+[int]$step.toY)
    [uint32]$pointPid=0; [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::WindowFromPoint($p0),[ref]$pointPid)
    if($pointPid -ne $proc.Id){throw 'Drag start point is occluded by another application; capture again.'}
    [uint32]$endPid=0; [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::WindowFromPoint($p1),[ref]$endPid)
    if($endPid -ne $proc.Id){throw 'Drag end point is occluded by another application; capture again.'}
    [void][DesktopNative]::SetCursorPos($p0.X,$p0.Y); Wait-DesktopIdle $proc 20
    $actual=[Windows.Forms.Cursor]::Position
    if([Math]::Abs($actual.X-$p0.X) -gt 2 -or [Math]::Abs($actual.Y-$p0.Y) -gt 2){
     $clip=[DesktopNative+RECT]::new(); [void][DesktopNative]::GetClipCursor([ref]$clip)
     throw "Cursor clipped or moved; expected=($($p0.X),$($p0.Y)) actual=($($actual.X),$($actual.Y)) clipRect=($($clip.Left),$($clip.Top),$($clip.Right),$($clip.Bottom)); input cancelled"
    }
    $down=2; $up=4; if($step.button -eq 'right'){$down=8;$up=16}
    $dragSteps=if($step.steps){[Math]::Max(2,[Math]::Min(25,[int]$step.steps))}else{8}
    [DesktopNative]::mouse_event($down,0,0,0,[UIntPtr]::Zero)
    try {
     for($ds=1;$ds -le $dragSteps;$ds++){
      $nx=[int][Math]::Round($p0.X+($p1.X-$p0.X)*$ds/$dragSteps)
      $ny=[int][Math]::Round($p0.Y+($p1.Y-$p0.Y)*$ds/$dragSteps)
      [void][DesktopNative]::SetCursorPos($nx,$ny)
      Start-Sleep -Milliseconds 12
     }
    } finally {[DesktopNative]::mouse_event($up,0,0,0,[UIntPtr]::Zero)}
    $previousClick=$null
   }else{
   if ($step.x -lt 0 -or $step.y -lt 0 -or $step.x -ge ($rect.Right-$rect.Left) -or $step.y -ge ($rect.Bottom-$rect.Top)) {throw 'Coordinates outside application window'}
   $point=[DesktopNative+POINT]::new($rect.Left+[int]$step.x,$rect.Top+[int]$step.y)
   [uint32]$pointPid=0
   [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::WindowFromPoint($point),[ref]$pointPid)
   if($pointPid -ne $proc.Id){throw 'Click point is occluded by another application; capture again.'}
   [void][DesktopNative]::SetCursorPos($point.X,$point.Y)
   Wait-DesktopIdle $proc 20
   $actual=[Windows.Forms.Cursor]::Position
   if([Math]::Abs($actual.X-$point.X) -gt 2 -or [Math]::Abs($actual.Y-$point.Y) -gt 2){
    $clip=[DesktopNative+RECT]::new(); [void][DesktopNative]::GetClipCursor([ref]$clip)
    throw "Cursor clipped or moved; expected=($($point.X),$($point.Y)) actual=($($actual.X),$($actual.Y)) clipRect=($($clip.Left),$($clip.Top),$($clip.Right),$($clip.Bottom)); input cancelled"
   }
   $down=2; $up=4; if($step.button -eq 'right'){$down=8;$up=16}
   $count=1; if($step.double){$count=2}
   for($j=0;$j -lt $count;$j++){[DesktopNative]::mouse_event($down,0,0,0,[UIntPtr]::Zero);[DesktopNative]::mouse_event($up,0,0,0,[UIntPtr]::Zero);if($j+1 -lt $count){Wait-DesktopIdle $proc 60}}
   $previousClick=@{x=[int]$step.x;y=[int]$step.y;button=$(if($step.button -eq 'right'){'right'}else{'left'});time=$batchClock.ElapsedMilliseconds}
   }
   $completed++
   if($r.action -eq 'batch'){
    $settle=60;if($null -ne $r.settleMs){$settle=[int]$r.settleMs}
    if($settle -lt 20 -or $settle -gt 1000){throw 'Invalid settleMs'}
    Wait-DesktopIdle $proc $settle ([Math]::Max($settle,100))
   }
   }
   if($r.action -eq 'click'){Wait-DesktopIdle $proc 60 250}
   @{inputSent=$true;verified=$false;completed=$completed} | ConvertTo-Json -Compress
   }catch{
    @{inputSent=($completed -gt 0);verified=$false;completed=$completed;partial=$true;failure=$_.Exception.Message;note='Do not replay automatically; inspect current state.'} | ConvertTo-Json -Compress
   }
  }
  'keys' {[Windows.Forms.SendKeys]::SendWait([string]$r.keys); '{"inputSent":true,"verified":false}'}
  'text' {
   $escaped=([string]$r.text -replace '([+^%~(){}\[\]])','{$1}')
   [Windows.Forms.SendKeys]::SendWait($escaped)
   '{"inputSent":true,"verified":false}'
  }
  {$_ -in 'invoke','set_value','click_control'} {
   if($exportControl){
    # Validate the dialog and target in the same traversal, under one desktop lock.
    $dialogs=@($all | Where-Object {$_.Cached.ClassName -eq '#32770' -and $_.Cached.IsEnabled})
    if($dialogs.Count -ne 1 -or $dialogs[0].Cached.Name -notmatch $r.dialogPattern){
     throw 'Unexpected netlist dialog; inspect manually'
    }
    $dialog=$dialogs[0].Current
    if(!$dialog.IsEnabled -or $dialog.IsOffscreen -or $dialog.Name -ne $dialogs[0].Cached.Name -or [IntPtr]$dialog.NativeWindowHandle -ne $modal -or $modal -ne [DesktopNative]::ExportDialog($proc.Id)){
     throw 'Netlist dialog changed or not foreground; inspect manually'
    }
    if($r.expectedExportPath){
     $edits=@($all | Where-Object {$_.Cached.ClassName -eq 'Edit' -and $_.Cached.AutomationId -eq '1148' -and $_.Cached.IsEnabled -and !$_.Cached.IsOffscreen})
     if($edits.Count -ne 1 -or [DesktopNative]::ReadText([IntPtr]$edits[0].Current.NativeWindowHandle) -ne $r.expectedExportPath){
      throw 'Netlist destination changed before saving'
     }
    }
   }
   $matches=@(foreach($item in $all){
    $c=$item.Cached
    if((!$r.automationId -or $c.AutomationId -eq $r.automationId) -and (!$r.class -or $c.ClassName -eq $r.class) -and (!$r.name -or $c.Name -eq $r.name) -and (!$r.type -or $c.ControlType.ProgrammaticName -eq $r.type) -and !$c.IsOffscreen){$item}
   })
   if ($matches.Count -ne 1) {throw "Selector matched $($matches.Count) controls; require exactly one."}
   $el=$matches[0]
   $live=$el.Current
   if($exportControl -and ![DesktopNative]::IsChild([IntPtr]$dialog.NativeWindowHandle,[IntPtr]$live.NativeWindowHandle)){
    throw 'Netlist control does not belong to the active dialog'
   }
   if(!$live.IsEnabled -or $live.IsOffscreen -or ($r.automationId -and $live.AutomationId -ne $r.automationId) -or ($r.class -and $live.ClassName -ne $r.class) -or ($r.name -and $live.Name -ne $r.name) -or ($r.type -and $live.ControlType.ProgrammaticName -ne $r.type)){throw 'Selected control changed or disabled; inspect before continuing'}
   if($r.action -eq 'set_value') {
    $pat=$null
    if($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pat)){$pat.SetValue([string]$r.value);$actual=$pat.Current.Value}
    elseif($el.Current.ClassName -eq 'Edit'){
     $eh=[IntPtr]$el.Current.NativeWindowHandle;$res=[IntPtr]::Zero
     [void][DesktopNative]::SendMessageTimeout($eh,12,[IntPtr]::Zero,[string]$r.value,2,2000,[ref]$res)
     $actual=[DesktopNative]::ReadText($eh)
    }else{throw 'Control has no writable value'}
    @{verified=($actual -eq [string]$r.value);value=$actual} | ConvertTo-Json -Compress
   } else {
    $pat=$null
    if($r.action -ne 'click_control' -and $el.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pat)) {$pat.Invoke(); '{"inputSent":true,"verified":false,"method":"uia_invoke"}'}
    elseif($r.action -ne 'click_control' -and $el.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pat)) {$pat.Select(); '{"inputSent":true,"verified":false,"method":"uia_select"}'}
    elseif($r.action -ne 'click_control' -and $el.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$pat)) {$pat.Expand(); '{"inputSent":true,"verified":false,"method":"uia_expand"}'}
    elseif($r.action -ne 'click_control' -and $el.Current.ClassName -eq 'Button'){$res=[IntPtr]::Zero;[void][DesktopNative]::SendMessageTimeout([IntPtr]$el.Current.NativeWindowHandle,245,[IntPtr]::Zero,$null,2,2000,[ref]$res); '{"inputSent":true,"verified":false,"method":"bm_click"}'}
    elseif(!$exportControl) {
     $br=$live.BoundingRectangle
     if($br.IsEmpty -or $br.Width -le 0 -or $br.Height -le 0){throw 'Control has empty bounding rectangle'}
     $pt=[DesktopNative+POINT]::new([int][Math]::Round($br.Left+$br.Width/2),[int][Math]::Round($br.Top+$br.Height/2))
     $hitHwnd=[DesktopNative]::WindowFromPoint($pt)
     [uint32]$ptPid=0; [void][DesktopNative]::GetWindowThreadProcessId($hitHwnd,[ref]$ptPid)
     if($ptPid -ne $proc.Id){throw "Control click point ($($pt.X),$($pt.Y)) is occluded by another application"}
     $hitRoot=[DesktopNative]::GetAncestor($hitHwnd,2)
     $fgRoot=[DesktopNative]::GetAncestor([DesktopNative]::GetForegroundWindow(),2)
     if($hitRoot -ne $fgRoot -or ![DesktopNative]::IsWindowEnabled($hitRoot)){throw 'Control is behind a modal dialog or disabled window; inspect before continuing'}
     [void][DesktopNative]::SetCursorPos($pt.X,$pt.Y); Wait-DesktopIdle $proc 20
     $actual=[Windows.Forms.Cursor]::Position
     if([Math]::Abs($actual.X-$pt.X) -gt 2 -or [Math]::Abs($actual.Y-$pt.Y) -gt 2){
      $clip=[DesktopNative+RECT]::new(); [void][DesktopNative]::GetClipCursor([ref]$clip)
      throw "Cursor clipped or moved; expected=($($pt.X),$($pt.Y)) actual=($($actual.X),$($actual.Y)) clipRect=($($clip.Left),$($clip.Top),$($clip.Right),$($clip.Bottom)); input cancelled"
     }
     [DesktopNative]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [DesktopNative]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
     Wait-DesktopIdle $proc 60 200
     @{inputSent=$true;verified=$false;method='bounding_rect_click';x=$pt.X;y=$pt.Y} | ConvertTo-Json -Compress
    }
    else {throw 'Control has no supported invoke pattern; use screenshot coordinates.'}
   }
  }
  {$_ -in 'menus','menu'} {
   function ReadMenus([IntPtr]$menu,[string]$prefix) {
    $count=[DesktopNative]::GetMenuItemCount($menu)
    for($mi=0;$mi -lt $count;$mi++){
     $sb=[Text.StringBuilder]::new(512);[void][DesktopNative]::GetMenuString($menu,$mi,$sb,512,1024)
     $name=$sb.ToString();$sub=[DesktopNative]::GetSubMenu($menu,$mi);$state=[DesktopNative]::GetMenuState($menu,$mi,1024)
     if($sub -ne [IntPtr]::Zero){
      $refresh=[IntPtr]::Zero
      [void][DesktopNative]::SendMessageRaw($h,279,$sub,[IntPtr]$mi,2,2000,[ref]$refresh)
      ReadMenus $sub ($prefix+$name+'/')
     }
     elseif($name){@{name=$name;path=$prefix+$name;command=[DesktopNative]::GetMenuItemID($menu,$mi);enabled=(($state -band 3) -eq 0);checked=(($state -band 8) -ne 0)}}
    }
   }
   $menus=@(ReadMenus ([DesktopNative]::GetMenu($h)) '')
   if($r.action -eq 'menus'){ConvertTo-Json -InputObject $menus -Depth 5 -Compress}
   else{
    $match=@($menus|Where-Object {$_.command -eq $r.command -and $_.enabled})
    if($match.Count -ne 1){throw 'Menu command missing, disabled or ambiguous'}
    $res=[IntPtr]::Zero;[void][DesktopNative]::SendMessageTimeout($h,273,[IntPtr][int]$r.command,$null,2,2000,[ref]$res)
    '{"inputSent":true,"verified":false}'
   }
  }
  default {throw 'Unknown desktop action'}
 }
} catch {
 $cause=$_.Exception.GetBaseException()
 if($r.action -eq 'inspect' -and $cause -is [Windows.Automation.ElementNotAvailableException]){
  @{error='STALE_UIA: '+$cause.Message} | ConvertTo-Json -Compress
 }else{@{error=$_.Exception.Message} | ConvertTo-Json -Compress}
}
finally {if($locked){$mutex.ReleaseMutex()};$mutex.Dispose()}


}
if($Persistent){
 while($null -ne ($line=[Console]::ReadLine())){
  $requestId=$null
  try {
   $r=$line|ConvertFrom-Json;$requestId=$r.requestId
   if(!$requestId){throw 'Missing requestId'}
   $json=Invoke-DesktopRequest $r
   # Embed the original JSON unchanged: ConvertFrom-Json would unwrap []/[one].
   $response='{"requestId":'+($requestId|ConvertTo-Json -Compress)+',"result":'+[string]$json+'}' 
  }catch{$response=@{requestId=$requestId;result=@{error=$_.Exception.Message}}|ConvertTo-Json -Depth 4 -Compress}
  [Console]::WriteLine($response);[Console]::Out.Flush()
 }
}else{
 $r=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Request))|ConvertFrom-Json
 $json=Invoke-DesktopRequest $r
 Write-Output $json
 $parsed=$json|ConvertFrom-Json
 if($parsed -isnot [array] -and $parsed.PSObject.Properties['error'] -and $parsed.error){exit 1}
}
