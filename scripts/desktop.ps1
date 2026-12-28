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
 [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
 public static IntPtr[] FindToolWindows(uint pid, string titleRegex, bool visibleOnly, IntPtr excludeHwnd) {
  var list = new System.Collections.Generic.List<IntPtr>();
  var re = new System.Text.RegularExpressions.Regex(titleRegex, System.Text.RegularExpressions.RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(200));
  var title = new StringBuilder(256);
  WindowVisitor visit = delegate(IntPtr h, IntPtr unused) {
   if (h == excludeHwnd) return true;
   uint owner;
   GetWindowThreadProcessId(h, out owner);
   if (owner == pid && (!visibleOnly || IsWindowVisible(h))) {
    title.Clear();
    if (GetWindowText(h, title, title.Capacity) > 0) {
     string t = title.ToString();
     try {
      if (System.Text.RegularExpressions.Regex.IsMatch(t, @" - Proteus\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return true;
      if (re.IsMatch(t) && !System.Text.RegularExpressions.Regex.IsMatch(t, @"^(No|\d+)\s+Messages?$")) {
       RECT r;
       if (!visibleOnly || (GetWindowRect(h, out r) && (r.Right - r.Left) >= 80 && (r.Bottom - r.Top) >= 40)) {
        list.Add(h);
       }
      }
     } catch (System.Text.RegularExpressions.RegexMatchTimeoutException) { return true; }
    }
   }
   return true;
  };
  EnumWindows(visit, IntPtr.Zero);
  return list.ToArray();
 }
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
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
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
 public static void SendUnicodeText(string text) {
  if(string.IsNullOrEmpty(text)) return;
  var events=new Input[text.Length*2];
  for(int i=0;i<events.Length;i++) {
   events[i].type=1;
   events[i].payload.key.scan=text[i/2];
   events[i].payload.key.flags=(uint)(4+2*(i%2)); // KEYEVENTF_UNICODE down/up (bypasses IME/UniKey)
  }
  if(SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Input)))!=events.Length)
   throw new InvalidOperationException("Incomplete Unicode text input; inspect before continuing");
 }
 public static void EnterModel(string model) {
  SendUnicodeText(model);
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
 public static System.Collections.Generic.Dictionary<string,object> DetectSheetBorder(System.Drawing.Bitmap bmp,int rx,int ry,int rw,int rh) {
  int x0=Math.Max(0,Math.Min(rx,bmp.Width-1));
  int y0=Math.Max(0,Math.Min(ry,bmp.Height-1));
  int x1=x0+Math.Min(bmp.Width-x0,Math.Max(1,rw));
  int y1=y0+Math.Min(bmp.Height-y0,Math.Max(1,rh));
  var rect=new System.Drawing.Rectangle(0,0,bmp.Width,bmp.Height);
  var data=bmp.LockBits(rect,System.Drawing.Imaging.ImageLockMode.ReadOnly,System.Drawing.Imaging.PixelFormat.Format32bppArgb);
  try {
   int stride=data.Stride;
   var buf=new byte[stride*bmp.Height];
   Marshal.Copy(data.Scan0,buf,0,buf.Length);
   return DetectSheetBorderBuf(buf,stride,x0,y0,x1,y1);
  } finally { bmp.UnlockBits(data); }
 }
 static System.Collections.Generic.Dictionary<string,object> DetectSheetBorderBuf(byte[] buf,int stride,int x0,int y0,int x1,int y1) {
  var vCols=new System.Collections.Generic.List<int>();
  var hRows=new System.Collections.Generic.List<int>();
  int spanY=Math.Max(1,y1-y0);
  int spanX=Math.Max(1,x1-x0);
  int vNeed=Math.Max(20,(int)(spanY*0.35));
  int hNeed=Math.Max(20,(int)(spanX*0.35));
  for(int x=x0;x<x1;x++) {
   int hits=0;
   for(int y=y0;y<y1;y+=2) {
    int i=y*stride+x*4;
    if(buf[i]>=180 && buf[i+1]<=80 && buf[i+2]<=80) hits+=2;
   }
   if(hits>=vNeed) {
    if(vCols.Count==0 || x-vCols[vCols.Count-1]>4) vCols.Add(x);
   }
  }
  for(int y=y0;y<y1;y++) {
   int hits=0;
   for(int x=x0;x<x1;x+=2) {
    int i=y*stride+x*4;
    if(buf[i]>=180 && buf[i+1]<=80 && buf[i+2]<=80) hits+=2;
   }
   if(hits>=hNeed) {
    if(hRows.Count==0 || y-hRows[hRows.Count-1]>4) hRows.Add(y);
   }
  }
  int left=vCols.Count>0?vCols[0]:-1;
  int right=vCols.Count>1?vCols[vCols.Count-1]:-1;
  int top=hRows.Count>0?hRows[0]:-1;
  int bottom=hRows.Count>1?hRows[hRows.Count-1]:-1;
  bool isFit=(left>0 && right>left+200 && top>0 && bottom>top+200);
  return new System.Collections.Generic.Dictionary<string,object>{
   {"left",left},{"right",right},{"top",top},{"bottom",bottom},{"isFit",isFit}
  };
 }
 public static System.Collections.Generic.Dictionary<string,object> SnapshotRoi(System.Drawing.Bitmap bmp,int rx,int ry,int rw,int rh,out byte[] pixels) {
  int x0=Math.Max(0,Math.Min(rx,bmp.Width-1));
  int y0=Math.Max(0,Math.Min(ry,bmp.Height-1));
  int cw=Math.Max(1,Math.Min(rw,bmp.Width-x0));
  int ch=Math.Max(1,Math.Min(rh,bmp.Height-y0));
  var rect=new System.Drawing.Rectangle(x0,y0,cw,ch);
  var data=bmp.LockBits(rect,System.Drawing.Imaging.ImageLockMode.ReadOnly,System.Drawing.Imaging.PixelFormat.Format32bppArgb);
  pixels=new byte[cw*ch*4];
  int greenPx=0, darkPx=0;
  try {
   for(int y=0;y<ch;y++) {
    Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),pixels,y*cw*4,cw*4);
    int ro=y*cw*4;
    for(int x=0;x<cw;x++) {
     int i=ro+x*4;
     byte b=pixels[i], g=pixels[i+1], r=pixels[i+2];
     if(r<=20 && g>=40 && g<=105 && b<=20) greenPx++;
     if(r<95 && g<95 && b<95) darkPx++;
    }
   }
  } finally { bmp.UnlockBits(data); }
  using(var sha=System.Security.Cryptography.SHA256.Create()) {
   var hBytes=sha.ComputeHash(pixels);
   var sb=new StringBuilder(16);
   for(int i=0;i<8;i++) sb.Append(hBytes[i].ToString("x2"));
   return new System.Collections.Generic.Dictionary<string,object>{
    {"x",x0},{"y",y0},{"width",cw},{"height",ch},{"hash",sb.ToString()},{"greenPx",greenPx},{"darkPx",darkPx}
   };
  }
 }
 public static System.Collections.Generic.Dictionary<string,object> DiffRoiBytes(byte[] before,byte[] after,int greenBefore,int greenAfter,int darkBefore,int darkAfter) {
  int totalPx=Math.Min(before.Length,after.Length)/4;
  int changed=0;
  for(int i=0;i<totalPx*4;i+=4) {
   int db=Math.Abs(before[i]-after[i]);
   int dg=Math.Abs(before[i+1]-after[i+1]);
   int dr=Math.Abs(before[i+2]-after[i+2]);
   if(db+dg+dr>=24) changed++;
  }
  double ratio=totalPx>0?Math.Round((double)changed/totalPx,6):0;
  return new System.Collections.Generic.Dictionary<string,object>{
   {"totalPixels",totalPx},{"changedPixels",changed},{"changedRatio",ratio},
   {"greenDelta",greenAfter-greenBefore},{"darkDelta",darkAfter-darkBefore},{"changed",(changed>0)}
  };
 }
 public static System.Collections.Generic.Dictionary<string,object> ScanCanvas(
   System.Drawing.Bitmap bmp,int rx,int ry,int rw,int rh,
   int[] scanX,int[] scanY,bool findBoxes,bool findDots,bool findPins,int[] probeXY,bool findLogicControls=false) {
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
   // 1. Wire scan lines (Proteus dark-green wires: R<=20, G=40..105, B<=20)
   var wiresX=new System.Collections.Generic.Dictionary<string,System.Collections.Generic.List<int>>();
   if(scanX!=null) {
    foreach(int sx in scanX) {
     if(sx<0||sx>=bmp.Width) continue;
     var runs=new System.Collections.Generic.List<int>();
     bool inRun=false; int start=0;
     for(int y=y0;y<y1;y++) {
      int idx=y*stride+sx*4;
      byte b=buf[idx],g=buf[idx+1],r=buf[idx+2];
      bool isG=(r<=20 && g>=40 && g<=105 && b<=20);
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
      bool isG=(r<=20 && g>=40 && g<=105 && b<=20);
      if(isG && !inRun){inRun=true;start=x;}
      else if(!isG && inRun){inRun=false;runs.Add((start+x-1)/2);}
     }
     if(inRun) runs.Add((start+x1-1)/2);
     wiresY[sy.ToString()]=runs;
    }
   }
   result["wires"]=new System.Collections.Generic.Dictionary<string,object>{{"verticalScans",wiresX},{"horizontalScans",wiresY}};
   result["sheetBorder"]=DetectSheetBorderBuf(buf,stride,x0,y0,x1,y1);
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
      else if(r>195 && g<45 && b<45) tag[tRow+(x-x0)]=1;
      else if(b>=145 && r<45 && g<45) tag[tRow+(x-x0)]=2;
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
      // Logic pin dots are compact square blobs ~3..11px (exclude 1px grid lines or large UI blocks)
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
   // 3. IC rectangle detector + optional pin tip detector (Proteus dark-red R=110..155, G<=20, B<=20)
   if(findBoxes) {
    var boxes=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
    var rawBoxes=new System.Collections.Generic.List<int[]>();
    for(int y=y0;y<y1-20;y++) {
     int rowOff=y*stride;
     int x=x0;
     while(x<x1-20) {
      int idx=rowOff+x*4;
      if(buf[idx+2]>=110 && buf[idx+2]<=155 && buf[idx+1]<=20 && buf[idx]<=20) {
       int ex=x;
       int gap=0;
       while(ex<x1) {
        int ei=rowOff+ex*4;
        bool isRed=(buf[ei+2]>=110 && buf[ei+2]<=155 && buf[ei+1]<=20 && buf[ei]<=20);
        if(isRed){ gap=0; ex++; }
        else if(gap<8 && ex>x){ gap++; ex++; }
        else break;
       }
       ex-=gap;
       int w=ex-x;
       if(w>=24 && w<=240) {
        int redTop=0;
        for(int tx=x;tx<ex;tx++){int ti=rowOff+tx*4; if(buf[ti+2]>=110 && buf[ti+2]<=155 && buf[ti+1]<=20 && buf[ti]<=20) redTop++;}
        int ey=y, vGap=0, vRedL=0, vRedR=0;
        while(ey<y1) {
         int li=ey*stride+x*4, ri=ey*stride+(ex-1)*4;
         bool lOk=(buf[li+2]>=110 && buf[li+2]<=155 && buf[li+1]<=20 && buf[li]<=20);
         bool rOk=(buf[ri+2]>=110 && buf[ri+2]<=155 && buf[ri+1]<=20 && buf[ri]<=20);
         if(lOk && rOk) { vGap=0; vRedL++; vRedR++; ey++; }
         else if((lOk || rOk) && vGap<2 && ey>y) { vGap++; if(lOk) vRedL++; if(rOk) vRedR++; ey++; }
         else break;
        }
        ey-=vGap;
        int h=ey-y;
        if(redTop*10>=w*7 && h>=24 && h<=340 && vRedL*10>=h*8 && vRedR*10>=h*8) {
         bool dup=false;
         foreach(var prev in rawBoxes) {
          if(Math.Abs(prev[0]-x)<=6 && Math.Abs(prev[1]-y)<=6 && Math.Abs(prev[2]-w)<=6 && Math.Abs(prev[3]-h)<=6) { dup=true; break; }
         }
         if(!dup && rawBoxes.Count<60) {
          rawBoxes.Add(new int[]{x,y,w,h});
         }
        }
       }
       x=ex+1;
      } else x++;
     }
    }
    // Fallback pass for ICs whose top edge is occluded by a black gridline: scan unbroken bottom edges upward.
    for(int y=y1-1;y>=y0+24;y--) {
     int rowOff=y*stride;
     int x=x0;
     while(x<x1-20) {
      int idx=rowOff+x*4;
      if(buf[idx+2]>=110 && buf[idx+2]<=155 && buf[idx+1]<=20 && buf[idx]<=20) {
       int ex=x;
       while(ex<x1 && buf[rowOff+ex*4+2]>=110 && buf[rowOff+ex*4+2]<=155 && buf[rowOff+ex*4+1]<=20 && buf[rowOff+ex*4]<=20) ex++;
       int w=ex-x;
       if(w>=24 && w<=240) {
        int sy=y;
        int blackLeft=0;
        int blackRight=0;
        while(sy>=y0) {
         int li=sy*stride+x*4, ri=sy*stride+(ex-1)*4;
         bool lRed=(buf[li+2]>=110 && buf[li+2]<=155 && buf[li+1]<=20 && buf[li]<=20);
         bool rRed=(buf[ri+2]>=110 && buf[ri+2]<=155 && buf[ri+1]<=20 && buf[ri]<=20);
         bool lBlk=(!lRed && x>x0 && buf[sy*stride+(x-1)*4+2]<=15 && buf[sy*stride+(x-1)*4+1]<=15 && buf[sy*stride+(x-1)*4]<=15);
         bool rBlk=(!rRed && ex<x1 && buf[sy*stride+ex*4+2]<=15 && buf[sy*stride+ex*4+1]<=15 && buf[sy*stride+ex*4]<=15);
         bool lOk=lRed||lBlk;
         bool rOk=rRed||rBlk;
         if(!lOk||!rOk) break;
         if(lBlk) blackLeft++;
         if(rBlk) blackRight++;
         sy--;
        }
        int bxLeft=(blackLeft>0 && x>x0)?x-1:x;
        int bw=w+(blackLeft>0?1:0)+(blackRight>0?1:0);
        int topY=sy+1;
        int h=y-topY+1;
        if(h>=24 && h<=340 && (blackLeft*2<h || blackRight*2<h)) {
         bool dup=false;
         foreach(var prev in rawBoxes) {
          if(Math.Abs(prev[0]-bxLeft)<=6 && Math.Abs(prev[1]-topY)<=6 && Math.Abs(prev[2]-bw)<=6 && Math.Abs(prev[3]-h)<=6) { dup=true; break; }
         }
         if(!dup && rawBoxes.Count<60) {
          rawBoxes.Add(new int[]{bxLeft,topY,bw,h});
         }
        }
       }
       x=ex+1;
      } else x++;
     }
    }
    var pinDeltas=new System.Collections.Generic.List<int>();
    var pinDeltasAll=new System.Collections.Generic.List<int>();
    var pinRunAvgs=new System.Collections.Generic.List<double>();
    foreach(var b0 in rawBoxes) {
     int bx=b0[0], by=b0[1], bw=b0[2], bh=b0[3];
     var boxObj=new System.Collections.Generic.Dictionary<string,object>{
      {"x",bx},{"y",by},{"width",bw},{"height",bh},{"centerX",bx+bw/2},{"centerY",by+bh/2}
     };
     if(findPins) {
      var leftPins=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
      var rightPins=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
      var topPins=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
      var bottomPins=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
      Func<int,int,bool> isDarkRed=(px0,py0)=>{
       int ii=py0*stride+px0*4;
       return buf[ii+2]>=110 && buf[ii+2]<=155 && buf[ii+1]<=20 && buf[ii]<=20;
      };
      Action<System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>,int,int,bool,bool,bool> addPinIfNew=(list,tx,ty,verticalAxis,inverted,unused)=>{
       int coord=verticalAxis?ty:tx;
       foreach(var ep in list){
        int ec=verticalAxis?(int)ep["y"]:(int)ep["x"];
        if(Math.Abs(ec-coord)<=3) return;
       }
       var pObj=new System.Collections.Generic.Dictionary<string,object>{{"x",tx},{"y",ty}};
       if(inverted) pObj["inverted"]=true;
       list.Add(pObj);
      };
      // Scan left pins: primary at bx-4 (stem continuity from bx-1), secondary bubble scan at bx-10
      foreach(var off in new int[]{4,10}) {
       if(bx<off+1) continue;
       int sx=bx-off; bool inRun=false; int runStart=0; bool isBub=(off==10);
       for(int py=by+2;py<=by+bh-3;py++) {
        bool isRed=isDarkRed(sx,py);
        if(isRed && !inRun){inRun=true;runStart=py;}
        else if(!isRed && inRun){
         inRun=false;
         if(py-runStart<=4) {
          int cy=(runStart+py-1)/2;
          if(!isBub && (!isDarkRed(bx-1,cy) || !isDarkRed(bx-2,cy) || !isDarkRed(bx-3,cy))) continue;
          int tip=bx-off;
          for(int step=off;step<=45 && bx-step>=0;step++) {
           if(isDarkRed(bx-step,cy)) tip=bx-step;
           else if(step>off+3) break;
          }
          int minReach=isBub?(off+2):4;
          if(bx-tip>=minReach) addPinIfNew(leftPins,tip,cy,true,isBub,false);
         }
        }
       }
      }
      // Scan right pins: primary at bx+bw+3 (stem continuity from bx+bw), secondary bubble scan at bx+bw+9
      foreach(var off in new int[]{3,9}) {
       if(bx+bw+off+1>=bmp.Width) continue;
       int sx=bx+bw+off; bool inRun=false; int runStart=0; bool isBub=(off==9);
       for(int py=by+2;py<=by+bh-3;py++) {
        bool isRed=isDarkRed(sx,py);
        if(isRed && !inRun){inRun=true;runStart=py;}
        else if(!isRed && inRun){
         inRun=false;
         if(py-runStart<=4) {
          int cy=(runStart+py-1)/2;
          if(!isBub && (!isDarkRed(bx+bw,cy) || !isDarkRed(bx+bw+1,cy) || !isDarkRed(bx+bw+2,cy))) continue;
          int tip=bx+bw+off;
          for(int step=off;step<=45 && bx+bw+step<bmp.Width;step++) {
           if(isDarkRed(bx+bw+step,cy)) tip=bx+bw+step;
           else if(step>off+3) break;
          }
          int minReach=isBub?(off+2):4;
          if(tip-(bx+bw)>=minReach) addPinIfNew(rightPins,tip,cy,true,isBub,false);
         }
        }
       }
      }
      // Scan top pins: primary at by-4 (stem continuity from by-1), secondary bubble scan at by-10
      foreach(var off in new int[]{4,10}) {
       if(by<off+1) continue;
       int sy=by-off; bool inRun=false; int runStart=0; bool isBub=(off==10);
       for(int px=bx+2;px<=bx+bw-3;px++) {
        bool isRed=isDarkRed(px,sy);
        if(isRed && !inRun){inRun=true;runStart=px;}
        else if(!isRed && inRun){
         inRun=false;
         if(px-runStart<=4) {
          int cx=(runStart+px-1)/2;
          if(!isBub && (!isDarkRed(cx,by-1) || !isDarkRed(cx,by-2) || !isDarkRed(cx,by-3))) continue;
          int tip=by-off;
          for(int step=off;step<=45 && by-step>=0;step++) {
           if(isDarkRed(cx,by-step)) tip=by-step;
           else if(step>off+3) break;
          }
          int minReach=isBub?(off+2):4;
          if(by-tip>=minReach) addPinIfNew(topPins,cx,tip,false,isBub,false);
         }
        }
       }
      }
      // Scan bottom pins: primary at by+bh+3 (stem continuity from by+bh), secondary bubble scan at by+bh+9
      foreach(var off in new int[]{3,9}) {
       if(by+bh+off+1>=bmp.Height) continue;
       int sy=by+bh+off; bool inRun=false; int runStart=0; bool isBub=(off==9);
       for(int px=bx+2;px<=bx+bw-3;px++) {
        bool isRed=isDarkRed(px,sy);
        if(isRed && !inRun){inRun=true;runStart=px;}
        else if(!isRed && inRun){
         inRun=false;
         if(px-runStart<=4) {
          int cx=(runStart+px-1)/2;
          if(!isBub && (!isDarkRed(cx,by+bh) || !isDarkRed(cx,by+bh+1) || !isDarkRed(cx,by+bh+2))) continue;
          int tip=by+bh+off;
          for(int step=off;step<=45 && by+bh+step<bmp.Height;step++) {
           if(isDarkRed(cx,by+bh+step)) tip=by+bh+step;
           else if(step>off+3) break;
          }
          int minReach=isBub?(off+2):4;
          if(tip-(by+bh)>=minReach) addPinIfNew(bottomPins,cx,tip,false,isBub,false);
         }
        }
       }
      }
      leftPins.Sort((a,b)=>((int)a["y"]).CompareTo((int)b["y"]));
      rightPins.Sort((a,b)=>((int)a["y"]).CompareTo((int)b["y"]));
      topPins.Sort((a,b)=>((int)a["x"]).CompareTo((int)b["x"]));
      bottomPins.Sort((a,b)=>((int)a["x"]).CompareTo((int)b["x"]));
      for(int i=1;i<leftPins.Count;i++){
       int d=(int)leftPins[i]["y"]-(int)leftPins[i-1]["y"];
       if(d>=5 && d<=35){
        pinDeltasAll.Add(d);
        if(!leftPins[i].ContainsKey("inverted") && !leftPins[i-1].ContainsKey("inverted")) pinDeltas.Add(d);
       }
      }
      for(int i=1;i<rightPins.Count;i++){
       int d=(int)rightPins[i]["y"]-(int)rightPins[i-1]["y"];
       if(d>=5 && d<=35){
        pinDeltasAll.Add(d);
        if(!rightPins[i].ContainsKey("inverted") && !rightPins[i-1].ContainsKey("inverted")) pinDeltas.Add(d);
       }
      }
      Action<System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>> collectRuns=(plist)=>{
       var cleanList=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
       foreach(var pe in plist){ if(!pe.ContainsKey("inverted")) cleanList.Add(pe); }
       int rStart=0;
       for(int i=1;i<=cleanList.Count;i++){
        int d=(i<cleanList.Count)?((int)cleanList[i]["y"]-(int)cleanList[i-1]["y"]):-1;
        int d0=(rStart+1<cleanList.Count)?((int)cleanList[rStart+1]["y"]-(int)cleanList[rStart]["y"]):-1;
        if(i==cleanList.Count || d<5 || d>35 || Math.Abs(d-d0)>1){
         int count=i-rStart;
         if(count>=3 && d0>=5 && d0<=35){
          double avg=((int)cleanList[i-1]["y"]-(int)cleanList[rStart]["y"])/(double)(count-1);
          pinRunAvgs.Add(avg);
         }
         rStart=(i<cleanList.Count && d>=5 && d<=35 && Math.Abs(d-d0)>1)?(i-1):i;
        }
       }
      };
      collectRuns(leftPins);
      collectRuns(rightPins);
      boxObj["pins"]=new System.Collections.Generic.Dictionary<string,object>{
       {"left",leftPins},{"right",rightPins},{"top",topPins},{"bottom",bottomPins}
      };
     }
     boxes.Add(boxObj);
    }
    result["icBoxes"]=boxes;
    var activeDeltas=pinDeltas.Count>=2?pinDeltas:pinDeltasAll;
    if(findPins && activeDeltas.Count>0) {
     activeDeltas.Sort();
     int p25=activeDeltas[activeDeltas.Count/4];
     double sum=0; int cntP=0;
     foreach(double ra in pinRunAvgs){ if(Math.Abs(ra-p25)<=1.25){ sum+=ra; cntP++; } }
     if(cntP==0){
      foreach(int d in activeDeltas){ if(Math.Abs(d-p25)<=1){ sum+=d; cntP++; } }
     }
     double exactPitch=cntP>0 ? Math.Round(sum/cntP, 2) : (double)p25;
     result["gridPitchPx"]=exactPitch;
    }
   }
   if(!result.ContainsKey("gridPitchPx")) {
    // Estimate gridPitchPx from beige canvas grid-dot periodicity (regular darker dips vs background).
    var gDists=new System.Collections.Generic.List<int>();
    int sampleStepY=Math.Max(1,(y1-y0)/12);
    for(int sy=y0+20;sy<y1-20;sy+=sampleStepY) {
     int lastDip=-1; int rowOff=sy*stride;
     for(int sx=x0+20;sx<x1-20;sx++) {
      int idx=rowOff+sx*4;
      byte b=buf[idx], g=buf[idx+1], r=buf[idx+2];
      bool isDip=(r>=165 && r<=212 && g>=165 && g<=212 && b>=150 && b<=198 && Math.Abs(r-g)<=8);
      if(isDip) {
       if(lastDip>=0){ int d=sx-lastDip; if(d>=5 && d<=32) gDists.Add(d); }
       lastDip=sx;
       sx+=2;
      }
     }
    }
    if(gDists.Count>=12) {
     var hist=new System.Collections.Generic.Dictionary<int,int>();
     foreach(int d in gDists){ hist[d]=hist.ContainsKey(d)?hist[d]+1:1; }
     int bestD=0, bestC=0;
     foreach(var kv in hist){ if(kv.Value>bestC){ bestC=kv.Value; bestD=kv.Key; } }
     if(bestD>=5 && bestC>=6) result["gridPitchPx"]=(double)bestD;
    }
   }
   // 4. Local probe sampler for LOGICPROBE boxes / pin dots (0 screenshots!)
   if(probeXY!=null && probeXY.Length>=2) {
    var probes=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
    for(int i=0;i+1<probeXY.Length;i+=2) {
     int px=probeXY[i], py=probeXY[i+1];
     int lx0=Math.Max(0,px-6), lx1=Math.Min(bmp.Width-1,px+6);
     int ly0=Math.Max(0,py-6), ly1=Math.Min(bmp.Height-1,py+6);
     int redPx=0, bluePx=0, yelPx=0, grayPx=0;
     for(int y=ly0;y<=ly1;y++) {
      int rowOff=y*stride;
      for(int x=lx0;x<=lx1;x++) {
       int idx=rowOff+x*4;
       byte b=buf[idx], g=buf[idx+1], r=buf[idx+2];
       if(r>=200 && g>=200 && b<=60) yelPx++;
       else if(r>=190 && g<=55 && b<=55) redPx++;
       else if(b>=145 && r<=55 && g<=55) bluePx++;
       else if(r>=115 && r<=145 && Math.Abs(r-g)<=5 && Math.Abs(g-b)<=5) grayPx++;
      }
     }
     string state="UNKNOWN";
     object val=null;
     if(yelPx>=4){state="CONTENTION";}
     else if((redPx>=4 && bluePx<4) || (redPx>=6 && redPx>bluePx*2)){state="HIGH"; val=1;}
     else if((bluePx>=4 && redPx<4) || (bluePx>=6 && bluePx>redPx*2)){state="LOW"; val=0;}
     else if(grayPx>=6){state="HIZ";}
     probes.Add(new System.Collections.Generic.Dictionary<string,object>{
      {"x",px},{"y",py},{"state",state},{"value",val},
      {"redPx",redPx},{"bluePx",bluePx},{"yellowPx",yelPx},{"grayPx",grayPx}
     });
    }
    result["probes"]=probes;
   }
   // 5. Optional LOGICSTATE / LOGICTOGGLE / LOGICPROBE body detector
   if(findLogicControls) {
    int rw2=x1-x0, rh2=y1-y0;
    var ctag=new byte[rw2*rh2]; // 1=red,2=blue,3=yellow,4=gray
    for(int y=y0;y<y1;y++) {
     int rowOff=y*stride, tRow=(y-y0)*rw2;
     for(int x=x0;x<x1;x++) {
      int idx=rowOff+x*4;
      byte b=buf[idx], g=buf[idx+1], r=buf[idx+2];
      if(r>=200 && g>=200 && b<=60) ctag[tRow+(x-x0)]=3;
      else if(r>=190 && g<=55 && b<=55) ctag[tRow+(x-x0)]=1;
      else if(b>=145 && r<=55 && g<=55) ctag[tRow+(x-x0)]=2;
      else if(r>=115 && r<=145 && Math.Abs(r-g)<=5 && Math.Abs(g-b)<=5) ctag[tRow+(x-x0)]=4;
     }
    }
    var cv=new bool[rw2*rh2];
    var cq=new System.Collections.Generic.Queue<int>();
    var logicControls=new System.Collections.Generic.List<System.Collections.Generic.Dictionary<string,object>>();
    Func<int,int,bool> isBorderRed=(bx0,by0)=>{
     if(bx0<0||by0<0||bx0>=bmp.Width||by0>=bmp.Height) return false;
     int bi=by0*stride+bx0*4;
     return buf[bi+2]>=95 && buf[bi+2]<=165 && buf[bi+1]<=35 && buf[bi]<=35;
    };
    Func<int,int,bool> isBorderBlue=(bx0,by0)=>{
     if(bx0<0||by0<0||bx0>=bmp.Width||by0>=bmp.Height) return false;
     int bi=by0*stride+bx0*4;
     return buf[bi]>=95 && buf[bi]<=165 && buf[bi+1]<=35 && buf[bi+2]<=35;
    };
    for(int py=0;py<rh2;py++) {
     for(int px=0;px<rw2;px++) {
      int p=py*rw2+px;
      byte t=ctag[p];
      if(t==0||cv[p]) continue;
      int minX=px,maxX=px,minY=py,maxY=py,cnt=0;
      cv[p]=true; cq.Enqueue(p);
      while(cq.Count>0) {
       int cur=cq.Dequeue(); cnt++;
       int cx=cur%rw2, cy=cur/rw2;
       if(cx<minX)minX=cx; if(cx>maxX)maxX=cx; if(cy<minY)minY=cy; if(cy>maxY)maxY=cy;
       if(cx>0 && !cv[cur-1] && ctag[cur-1]==t){cv[cur-1]=true;cq.Enqueue(cur-1);}
       if(cx+1<rw2 && !cv[cur+1] && ctag[cur+1]==t){cv[cur+1]=true;cq.Enqueue(cur+1);}
       if(cy>0 && !cv[cur-rw2] && ctag[cur-rw2]==t){cv[cur-rw2]=true;cq.Enqueue(cur-rw2);}
       if(cy+1<rh2 && !cv[cur+rw2] && ctag[cur+rw2]==t){cv[cur+rw2]=true;cq.Enqueue(cur+rw2);}
      }
      int bw=maxX-minX+1, bh=maxY-minY+1;
      if(bw<7 || bw>48 || bh<7 || bh>40 || cnt<30) continue;
      double density=(double)cnt/(bw*bh);
      if(density<0.28) continue;
      int ax=x0+minX, ay=y0+minY, ax2=x0+maxX, ay2=y0+maxY;
      int midX=(ax+ax2)/2, midY=(ay+ay2)/2;
      Func<int,int,bool> isEdge=(ex0,ey0)=> isBorderRed(ex0,ey0) || (t==2 && isBorderBlue(ex0,ey0));
      int borderSides=0;
      if(isEdge(ax-1,midY)||isEdge(ax-2,midY)) borderSides++;
      if(isEdge(ax2+1,midY)||isEdge(ax2+2,midY)) borderSides++;
      if(isEdge(midX,ay-1)||isEdge(midX,ay-2)) borderSides++;
      if(isEdge(midX,ay2+1)||isEdge(midX,ay2+2)) borderSides++;
      if(borderSides<2) continue;
      int redSides=0;
      if(isBorderRed(ax-1,midY)||isBorderRed(ax-2,midY)) redSides++;
      if(isBorderRed(ax2+1,midY)||isBorderRed(ax2+2,midY)) redSides++;
      if(isBorderRed(midX,ay-1)||isBorderRed(midX,ay-2)) redSides++;
      if(isBorderRed(midX,ay2+1)||isBorderRed(midX,ay2+2)) redSides++;
      string st=t==1?"HIGH":t==2?"LOW":t==3?"CONTENTION":"HIZ";
      object vl=t==1?(object)1:t==2?(object)0:null;
      string kind=(Math.Abs(bw-bh)<=3 && redSides>=2)?"probe":"state_or_toggle";
      logicControls.Add(new System.Collections.Generic.Dictionary<string,object>{
       {"kind",kind},{"x",ax},{"y",ay},{"width",bw},{"height",bh},
       {"centerX",midX},{"centerY",midY},{"state",st},{"value",vl}
      });
     }
    }
    logicControls.Sort((a,b)=>{
     int dy=((int)a["y"]).CompareTo((int)b["y"]);
     return dy!=0?dy:((int)a["x"]).CompareTo((int)b["x"]);
    });
    if(logicControls.Count>80) logicControls.RemoveRange(80,logicControls.Count-80);
    result["logicControls"]=logicControls;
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
$script:ToolbarCache=@{}
$script:RoiCache=@{}
function Ocr-BitmapRows([Drawing.Bitmap]$src,[string]$savePath='') {
 Add-Type -AssemblyName System.Runtime.WindowsRuntime
 $null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
 $null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
 $null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
 $null = [Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
 $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
 $awaitOp = {
  param($op, $type)
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  if (-not $t.Wait(15000)) { throw 'Windows OCR operation timed out' }
  $t.Result
 }
 $up = [Drawing.Bitmap]::new($src.Width * 2, $src.Height * 2)
 $tmp = Join-Path $env:TEMP ('pmcp_ocr_' + [Guid]::NewGuid().ToString('N') + '.png')
 try {
  $g = [Drawing.Graphics]::FromImage($up)
  try {
   $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
   $g.DrawImage($src, 0, 0, $up.Width, $up.Height)
  } finally { $g.Dispose() }
  if ($savePath) { $src.Save($savePath, [Drawing.Imaging.ImageFormat]::Png) }
  $up.Save($tmp, [Drawing.Imaging.ImageFormat]::Png)
  $sf = & $awaitOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmp)) ([Windows.Storage.StorageFile])
  $stream = & $awaitOp ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $sb = $null
  try {
   $dec = & $awaitOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
   $sb = & $awaitOp ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
   $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
   if ($null -eq $eng) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US')) }
   if ($null -eq $eng) { return @() }
   $res = & $awaitOp ($eng.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
  } finally {
   if ($null -ne $sb) { $sb.Dispose() }
   $stream.Dispose()
  }
  $words = [Collections.Generic.List[object]]::new()
  foreach ($ln in $res.Lines) {
   foreach ($w in $ln.Words) {
    $words.Add([pscustomobject]@{ t = [string]$w.Text; x = [double]$w.BoundingRect.X; y = [double]($w.BoundingRect.Y + $w.BoundingRect.Height / 2) })
   }
  }
  $rows = [Collections.Generic.List[object]]::new()
  foreach ($w in ($words | Sort-Object y, x)) {
   $hit = $null
   foreach ($row in $rows) { if ([Math]::Abs($row.y - $w.y) -le 12) { $hit = $row; break } }
   if ($null -ne $hit) { $hit.ws.Add($w) }
   else {
    $lst = [Collections.Generic.List[object]]::new(); $lst.Add($w)
    $rows.Add([pscustomobject]@{ y = $w.y; ws = $lst })
   }
  }
  $out = [Collections.Generic.List[string]]::new()
  foreach ($row in $rows) {
   $line = (($row.ws | Sort-Object x | ForEach-Object { $_.t }) -join ' ').Trim()
   if ($line) { $out.Add($line) }
  }
  return @($out)
 } finally {
  $up.Dispose()
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
 }
}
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

if($r.action -eq 'ocr_probe'){
 $bmp=[Drawing.Bitmap]::new(360,60)
 $g=[Drawing.Graphics]::FromImage($bmp)
 try {
  $g.Clear([Drawing.Color]::White)
  $font=[Drawing.Font]::new('Consolas',14)
  $br=[Drawing.SolidBrush]::new([Drawing.Color]::Black)
  try { $g.DrawString('Logic contention on BUS0',$font,$br,10,16) } finally { $br.Dispose(); $font.Dispose() }
  $lines=@(Ocr-BitmapRows $bmp '')
  @{lines=$lines;count=$lines.Count} | ConvertTo-Json -Depth 4 -Compress
 } finally { $g.Dispose(); $bmp.Dispose() }
 return
}
if($r.action -eq 'black_probe'){
 $bmp=[Drawing.Bitmap]::new(32,32)
 try{$black=[DesktopNative]::IsBlack($bmp);$bmp.SetPixel(31,31,[Drawing.Color]::White);@{black=$black;nonBlack=[DesktopNative]::IsBlack($bmp)}|ConvertTo-Json -Compress}finally{$bmp.Dispose()}
 return
}
if($r.action -eq 'scan_probe'){
 $bmp=[Drawing.Bitmap]::new(140,120)
 $g=[Drawing.Graphics]::FromImage($bmp)
 try {
  $g.Clear([Drawing.Color]::White)
  # 2px border odd-row dark-red IC box at (24,11) 30x40 (must deduplicate to 1 box)
  $penRed=[Drawing.Pen]::new([Drawing.Color]::FromArgb(128,0,0),1)
  $g.DrawRectangle($penRed,24,11,30,40)
  $g.DrawRectangle($penRed,25,12,28,38)
  # Left pins at y=20, 32 (extending left to x=12), short 5px normal pin at y=32 on right (x=54..59), and right pin at y=20 (extending right to x=66)
  $g.DrawLine($penRed,12,20,24,20)
  $g.DrawLine($penRed,12,32,24,32)
  $g.DrawLine($penRed,54,20,66,20)
  $g.DrawLine($penRed,54,32,59,32)
  # Active-LOW bubble pin on left edge at y=42 (hollow bubble at x=18..23, pin stem x=8..17)
  $g.DrawEllipse($penRed,18,40,5,5)
  $g.DrawLine($penRed,8,42,17,42)
  $penRed.Dispose()
  # Mock 14x14 LOGICPROBE/LOGICSTATE red-filled box with dark-red border at (110,70)
  $brHiBox=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(240,0,0))
  $g.FillRectangle($brHiBox,110,70,14,14)
  $brHiBox.Dispose()
  $penBorder=[Drawing.Pen]::new([Drawing.Color]::FromArgb(128,0,0),1)
  $g.DrawRectangle($penBorder,109,69,15,15)
  $penBorder.Dispose()
  # Mock 20x14 LOGICSTATE=0 dark-blue filled box with dark-blue border and light-gray center "0" at (40,70)
  $brLoBox=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(0,0,192))
  $g.FillRectangle($brLoBox,40,70,20,14)
  $brLoBox.Dispose()
  $brDigit=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(192,192,192))
  $g.FillRectangle($brDigit,46,73,6,8)
  $brDigit.Dispose()
  $penBlueBorder=[Drawing.Pen]::new([Drawing.Color]::FromArgb(0,0,128),1)
  $g.DrawRectangle($penBlueBorder,39,69,21,15)
  $penBlueBorder.Dispose()
  # Dark-green wire at y=25 from x=70..110
  $penWire=[Drawing.Pen]::new([Drawing.Color]::FromArgb(0,64,0),1)
  $g.DrawLine($penWire,70,25,110,25)
  $penWire.Dispose()
  # Large >200px gray block (must NOT create false-positive grayHiZ shards)
  $brGray=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(128,128,128))
  $g.FillRectangle($brGray,75,65,30,30)
  $brGray.Dispose()
  # 5x5 yellow contention dot at (80,23), dark-blue LOW dot (0,0,192) at (95,23), bright-red HIGH dot at (110,23)
  $brYel=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(255,255,0))
  $g.FillRectangle($brYel,78,21,5,5)
  $brYel.Dispose()
  $brBlue=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(0,0,192))
  $g.FillRectangle($brBlue,93,21,5,5)
  $brBlue.Dispose()
  $brHi=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(240,0,0))
  $g.FillRectangle($brHi,108,21,5,5)
  $brHi.Dispose()
  $scan=[DesktopNative]::ScanCanvas($bmp,0,0,140,120,[int[]]@(88),$null,$true,$true,$true,[int[]]@(80,23,95,23,110,23),$true)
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
 if($r.action -eq 'list_windows'){
  $wins=@(Get-Process -Name $processName -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | ForEach-Object {
   $tb=[Text.StringBuilder]::new(512); [void][DesktopNative]::GetWindowText($_.MainWindowHandle,$tb,512)
   @{pid=$_.Id;title=$tb.ToString()}
  })
  ConvertTo-Json -InputObject $wins -Depth 4 -Compress; return
 }
 if($r.action -eq 'close_window'){
  if(!$r.pid){throw 'close_window requires pid'}
  $targetProc=Get-Process -Id ([int]$r.pid) -ErrorAction SilentlyContinue
  if(!$targetProc){@{closed=$true;pid=[int]$r.pid;alreadyGone=$true}|ConvertTo-Json -Compress;return}
  if($targetProc.ProcessName -ine $processName){
   throw "Refusing to close process $($targetProc.ProcessName) (pid=$($targetProc.Id)); expected $processName"
  }
  if($r.force){
   Stop-Process -Id ([int]$r.pid) -Force -ErrorAction SilentlyContinue
   Start-Sleep -Milliseconds 200
   @{closed=$true;pid=[int]$r.pid;method='force'}|ConvertTo-Json -Compress;return
  }
  $res=[IntPtr]::Zero
  if($targetProc.MainWindowHandle -ne 0){
   [void][DesktopNative]::SendMessageTimeout($targetProc.MainWindowHandle,16,[IntPtr]::Zero,$null,2,1500,[ref]$res)
  }
  $exited=$targetProc.WaitForExit(1500)
  @{closed=$exited;pid=[int]$r.pid;method='wm_close'}|ConvertTo-Json -Compress;return
 }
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
 $isStaticToolbar=$r.action -eq 'click_control' -and !$exportControl -and $r.automationId -and ([string]$r.automationId -match '^Item (27[6-9]|409[6-9]|410[0-2]|411[2-8]|412[8-9]|413[0-5]|51[2-8])$')
 $toolbarCacheHit=$null
 if($isStaticToolbar -and [DesktopNative]::ExportDialog($proc.Id) -eq [IntPtr]::Zero){
  $trCheck=[DesktopNative+RECT]::new(); [void][DesktopNative]::GetWindowRect($h,[ref]$trCheck)
  $tKey="$($proc.Id)|$(($trCheck.Right-$trCheck.Left))|$(($trCheck.Bottom-$trCheck.Top))|$($r.automationId)|$([string]$r.name)"
  if($script:ToolbarCache.ContainsKey($tKey)){
   $cachedPt=$script:ToolbarCache[$tKey]
   $pt=[DesktopNative+POINT]::new($trCheck.Left+[int]$cachedPt.rx,$trCheck.Top+[int]$cachedPt.ry)
   $hitHwnd=[DesktopNative]::WindowFromPoint($pt)
   [uint32]$ptPid=0; [void][DesktopNative]::GetWindowThreadProcessId($hitHwnd,[ref]$ptPid)
   $hitRoot=[DesktopNative]::GetAncestor($hitHwnd,2)
   $fgRoot=[DesktopNative]::GetAncestor([DesktopNative]::GetForegroundWindow(),2)
   if($ptPid -eq $proc.Id -and $hitRoot -eq $h -and $fgRoot -eq $h -and [DesktopNative]::IsWindowEnabled($h)){
    $ptOk=$false
    try {
     $uEl=[Windows.Automation.AutomationElement]::FromPoint([Windows.Point]::new([double]$pt.X,[double]$pt.Y))
     if($null -ne $uEl){
      $uc=$uEl.Current
      if($uc.AutomationId -eq $r.automationId -and $uc.IsEnabled -and !$uc.IsOffscreen -and (!$r.name -or $uc.Name -eq $r.name)){
       $ptOk=$true
      }
     }
    } catch {}
    if($ptOk){
     [void][DesktopNative]::SetCursorPos($pt.X,$pt.Y); Wait-DesktopIdle $proc 10 25
     $actual=[Windows.Forms.Cursor]::Position
     if([Math]::Abs($actual.X-$pt.X) -le 2 -and [Math]::Abs($actual.Y-$pt.Y) -le 2){
      [DesktopNative]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [DesktopNative]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
      Wait-DesktopIdle $proc 20 60
      @{inputSent=$true;verified=$false;method='toolbar_cache_click';x=$pt.X;y=$pt.Y} | ConvertTo-Json -Compress
      return
     }
    }
   }
  }
 }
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
   for($uiaTry=0;$uiaTry -lt 2;$uiaTry++){
    try {
     $all.Add($win.GetUpdatedCache($cache))
     $desc=$win.FindAll([Windows.Automation.TreeScope]::Descendants,$filter)
     foreach ($el in $desc) {
      if ($all.Count -ge 1600) {
       if ($r.action -ne 'inspect' -or $r.scope) {throw 'Control limit exceeded; cannot establish selector uniqueness'}
       break
      }
      $all.Add($el)
     }
     break
    } catch {
     $msg=[string]$_.Exception.Message
     if($uiaTry -eq 0 -and ($msg -match 'HwndProxyElementProvider|ElementNotAvailable|COMException' -or $_.Exception.GetBaseException() -is [Windows.Automation.ElementNotAvailableException] -or $_.Exception.GetBaseException() -is [Runtime.InteropServices.COMException])){
      Start-Sleep -Milliseconds 80
      $all.Clear()
      continue
     }
     throw
    }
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
     if($c.ClassName -in @('Edit','ComboBox') -and $c.NativeWindowHandle){$v=[DesktopNative]::ReadText([IntPtr]$c.NativeWindowHandle)}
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
   if($r.parkCursor -ne $false){
    try { [void][DesktopNative]::SetCursorPos($rect.Left+80,$rect.Top+15) } catch {}
   }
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
    $findPins=if($null -ne $r.pinTips){[bool]$r.pinTips}else{$findBoxes}
    $findLogic=($r.logicControls -eq $true)
    [int[]]$probeXY=if($null -ne $r.probeXY){@($r.probeXY | ForEach-Object {[int]$_})}else{$null}
    $scan=[DesktopNative]::ScanCanvas($bmp,$rx,$ry,$rw,$rh,$sx,$sy,$findBoxes,$findDots,$findPins,$probeXY,$findLogic)
   $sbFull=[DesktopNative]::DetectSheetBorder($bmp,163,130,[Math]::Max(1,$w-167),[Math]::Max(1,$height-170))
   $scan['sheetBorder']=$sbFull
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
    sheetBorder=$scan['sheetBorder'];
    icBoxes=$scan['icBoxes'];
    logicDots=$scan['logicDots']
   }
   if($scan.ContainsKey('gridPitchPx')){$out.gridPitchPx=$scan['gridPitchPx']}
   if($scan.ContainsKey('probes')){$out.probes=$scan['probes']}
   if($scan.ContainsKey('logicControls')){$out.logicControls=$scan['logicControls']}
   if($r.output){$out.path=$r.output}
   $out | ConvertTo-Json -Depth 8 -Compress
  }
  'capture_roi' {
   if($r.parkCursor -ne $false){
    try { [void][DesktopNative]::SetCursorPos($rect.Left+80,$rect.Top+15) } catch {}
   }
   Wait-DesktopIdle $proc 15 80
   $w=$rect.Right-$rect.Left; $height=$rect.Bottom-$rect.Top
   if ($w -le 0 -or $height -le 0) {throw 'Invalid window bounds'}
   $bmp=[Drawing.Bitmap]::new($w,$height); $g=[Drawing.Graphics]::FromImage($bmp)
   $meta=$null; [byte[]]$pix=$null
   try {
    $dc=$g.GetHdc()
    try{$printed=[DesktopNative]::PrintWindow($h,$dc,2)}finally{$g.ReleaseHdc($dc)}
    if(!$printed -or [DesktopNative]::IsBlack($bmp)){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
    $rx=if($r.region){[int]$r.region.x}else{163}
    $ry=if($r.region){[int]$r.region.y}else{130}
    $rw=if($r.region){[int]$r.region.width}else{[Math]::Max(1,$w-167)}
    $rh=if($r.region){[int]$r.region.height}else{[Math]::Max(1,$height-184)}
    $meta=[DesktopNative]::SnapshotRoi($bmp,$rx,$ry,$rw,$rh,[ref]$pix)
   } finally {$g.Dispose();$bmp.Dispose()}
   if($script:RoiCache.Count -gt 24){$script:RoiCache.Clear()}
   $tok=[Guid]::NewGuid().ToString('N')
   $script:RoiCache[$tok]=@{pixels=$pix;greenPx=[int]$meta['greenPx'];darkPx=[int]$meta['darkPx'];x=[int]$meta['x'];y=[int]$meta['y'];width=[int]$meta['width'];height=[int]$meta['height']}
   @{token=$tok;pid=$proc.Id;x=$meta['x'];y=$meta['y'];width=$meta['width'];height=$meta['height'];hash=$meta['hash'];greenPx=$meta['greenPx'];darkPx=$meta['darkPx']} | ConvertTo-Json -Compress
  }
  'ocr_rois' {
   if($r.parkCursor -ne $false){
    try { [void][DesktopNative]::SetCursorPos($rect.Left+80,$rect.Top+15) } catch {}
   }
   Wait-DesktopIdle $proc 15 80
   $w=$rect.Right-$rect.Left; $height=$rect.Bottom-$rect.Top
   if ($w -le 0 -or $height -le 0) {throw 'Invalid window bounds'}
   $roiList=@($r.rois)
   if ($roiList.Count -lt 1 -or $roiList.Count -gt 32) {throw 'Expected 1..32 ROIs for ocr_rois'}
   $bmp=[Drawing.Bitmap]::new($w,$height); $g=[Drawing.Graphics]::FromImage($bmp)
   $results=[Collections.Generic.List[object]]::new()
   try {
    $dc=$g.GetHdc()
    try{$printed=[DesktopNative]::PrintWindow($h,$dc,2)}finally{$g.ReleaseHdc($dc)}
    if(!$printed -or [DesktopNative]::IsBlack($bmp)){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
    foreach($roi in $roiList){
     $rx=[Math]::Max(0,[Math]::Min($w-1,[int]$roi.x))
     $ry=[Math]::Max(0,[Math]::Min($height-1,[int]$roi.y))
     $rw=[Math]::Max(1,[Math]::Min($w-$rx,[int]$roi.width))
     $rh=[Math]::Max(1,[Math]::Min($height-$ry,[int]$roi.height))
     $cropped=[DesktopNative]::CropBitmap($bmp,$rx,$ry,$rw,$rh)
     try {
      $lines=@(Ocr-BitmapRows $cropped '')
      $results.Add(@{name=[string]$roi.name;lines=$lines;text=($lines -join ' ').Trim();region=@{x=$rx;y=$ry;width=$rw;height=$rh}})
     } finally { $cropped.Dispose() }
    }
   } finally {$g.Dispose();$bmp.Dispose()}
   @{ok=$true;pid=$proc.Id;results=@($results)} | ConvertTo-Json -Depth 6 -Compress
  }
  'diff_roi' {
   $tok=[string]$r.token
   if(!$tok -or !$script:RoiCache.ContainsKey($tok)){throw 'ROI token missing or expired'}
   $prev=$script:RoiCache[$tok]
   if($r.parkCursor -ne $false){
    try { [void][DesktopNative]::SetCursorPos($rect.Left+80,$rect.Top+15) } catch {}
   }
   Wait-DesktopIdle $proc 15 100
   $w=$rect.Right-$rect.Left; $height=$rect.Bottom-$rect.Top
   if ($w -le 0 -or $height -le 0) {throw 'Invalid window bounds'}
   $bmp=[Drawing.Bitmap]::new($w,$height); $g=[Drawing.Graphics]::FromImage($bmp)
   $meta=$null; [byte[]]$pix=$null
   try {
    $dc=$g.GetHdc()
    try{$printed=[DesktopNative]::PrintWindow($h,$dc,2)}finally{$g.ReleaseHdc($dc)}
    if(!$printed -or [DesktopNative]::IsBlack($bmp)){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
    $rx=if($r.region){[int]$r.region.x}else{[int]$prev.x}
    $ry=if($r.region){[int]$r.region.y}else{[int]$prev.y}
    $rw=if($r.region){[int]$r.region.width}else{[int]$prev.width}
    $rh=if($r.region){[int]$r.region.height}else{[int]$prev.height}
    $meta=[DesktopNative]::SnapshotRoi($bmp,$rx,$ry,$rw,$rh,[ref]$pix)
   } finally {$g.Dispose();$bmp.Dispose()}
   if($r.keep -ne $true){$script:RoiCache.Remove($tok)}
   $diff=[DesktopNative]::DiffRoiBytes([byte[]]$prev.pixels,$pix,[int]$prev.greenPx,[int]$meta['greenPx'],[int]$prev.darkPx,[int]$meta['darkPx'])
   @{token=$tok;pid=$proc.Id;totalPixels=$diff['totalPixels'];changedPixels=$diff['changedPixels'];changedRatio=$diff['changedRatio'];greenDelta=$diff['greenDelta'];darkDelta=$diff['darkDelta'];changed=$diff['changed']} | ConvertTo-Json -Compress
  }
  'check_fit' {
   Wait-DesktopIdle $proc 10 80
   $w=$rect.Right-$rect.Left; $height=$rect.Bottom-$rect.Top
   if ($w -le 0 -or $height -le 0) {throw 'Invalid window bounds'}
   $bmp=[Drawing.Bitmap]::new($w,$height); $g=[Drawing.Graphics]::FromImage($bmp)
   try {
    $dc=$g.GetHdc()
    try{$printed=[DesktopNative]::PrintWindow($h,$dc,2)}finally{$g.ReleaseHdc($dc)}
    if(!$printed -or [DesktopNative]::IsBlack($bmp)){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
    $sb=[DesktopNative]::DetectSheetBorder($bmp,163,130,[Math]::Max(1,$w-167),[Math]::Max(1,$height-170))
   } finally {$g.Dispose();$bmp.Dispose()}
   @{pid=$proc.Id;sheetBorder=$sb;isFit=[bool]$sb['isFit']} | ConvertTo-Json -Compress
  }
  'dismiss_modal' {
   $closed=$false; $method='none'; $title=''
   $modalH=[DesktopNative]::ExportDialog($proc.Id)
   if($modalH -ne [IntPtr]::Zero){
    $tb=[Text.StringBuilder]::new(256); [void][DesktopNative]::GetWindowText($modalH,$tb,256); $title=$tb.ToString()
    try {
     $mEl=[Windows.Automation.AutomationElement]::FromHandle($modalH)
     $btnCond=[Windows.Automation.AndCondition]::new(
      [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,'Button'),
      [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,'Cancel')
     )
     $cBtn=$mEl.FindFirst([Windows.Automation.TreeScope]::Descendants,$btnCond)
     if($null -ne $cBtn){
      $bp=$null
      if($cBtn.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$bp)){ $bp.Invoke(); $method='cancel_invoke' }
      else { $cr=[IntPtr]::Zero; [void][DesktopNative]::SendMessageTimeout([IntPtr]$cBtn.Current.NativeWindowHandle,245,[IntPtr]::Zero,$null,2,1000,[ref]$cr); $method='cancel_bm_click' }
     }
    } catch {}
    if($method -eq 'none'){
     $cr=[IntPtr]::Zero; [void][DesktopNative]::SendMessageTimeout($modalH,16,[IntPtr]::Zero,$null,2,1000,[ref]$cr); $method='wm_close'
    }
    $sw=[Diagnostics.Stopwatch]::StartNew()
    while($sw.ElapsedMilliseconds -lt 600 -and [DesktopNative]::IsWindowVisible($modalH)){ Start-Sleep -Milliseconds 25 }
    $closed=![DesktopNative]::IsWindowVisible($modalH)
   }
   @{pid=$proc.Id;closed=$closed;method=$method;title=$title} | ConvertTo-Json -Compress
  }
  {$_ -in 'click','batch'} {
   $steps=Get-DesktopSteps $r
   if($r.action -eq 'batch' -and $null -ne $r.settleMs -and ([int]$r.settleMs -lt 15 -or [int]$r.settleMs -gt 1000)){throw 'Invalid settleMs'}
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
    [DesktopNative]::SendUnicodeText([string]$step.text)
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
    [void][DesktopNative]::SetCursorPos($point.X,$point.Y)
    Wait-DesktopIdle $proc 25
    $actual=[Windows.Forms.Cursor]::Position
   }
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
    $settle=40;if($null -ne $r.settleMs){$settle=[int]$r.settleMs}
    if($settle -lt 15 -or $settle -gt 1000){throw 'Invalid settleMs'}
    Wait-DesktopIdle $proc $settle ([Math]::Max($settle,60))
   }
   }
   if($r.action -eq 'click'){Wait-DesktopIdle $proc 60 250}
   @{inputSent=$true;verified=$false;completed=$completed} | ConvertTo-Json -Compress
   }catch{
    @{inputSent=($completed -gt 0);verified=$false;completed=$completed;partial=$true;failure=$_.Exception.Message;note='Do not replay automatically; inspect current state.'} | ConvertTo-Json -Compress
   }
  }
  'focus' {
   @{focused=$true;pid=$proc.Id;title=$winTitle} | ConvertTo-Json -Compress
  }
  'status_bar' {
   $sbTexts=[Collections.Generic.List[string]]::new()
   $bottomY=$rect.Bottom-48
   $sbCond=[Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]@(
    [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::StatusBar),
    [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Text),
    [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Pane),
    [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
   ))
   $sbEls=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$sbCond)
   foreach($el in $sbEls){
    try {
     $br=$el.Current.BoundingRectangle
     if($br.IsEmpty -or $br.Y -lt $bottomY){continue}
     $nm=[string]$el.Current.Name
     if(![string]::IsNullOrWhiteSpace($nm) -and !$sbTexts.Contains($nm.Trim())){$sbTexts.Add($nm.Trim())}
     $vp=$null
     if($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$vp)){
      $vv=[string]$vp.Current.Value
      if(![string]::IsNullOrWhiteSpace($vv) -and !$sbTexts.Contains($vv.Trim())){$sbTexts.Add($vv.Trim())}
     }
    } catch {}
   }
   $msgCount=$null
   $sheetName=$null
   foreach($t in $sbTexts){
    if($t -match 'No\s+Messages'){$msgCount=0}
    elseif($t -match '(\d+)\s+Message'){$msgCount=[int]$Matches[1]}
    if($t -match '^(ROOT\s*-\s*.+)$'){$sheetName=$Matches[1]}
   }
   @{pid=$proc.Id;title=$winTitle;statusTexts=@($sbTexts);messageCount=$msgCount;sheetName=$sheetName} | ConvertTo-Json -Depth 4 -Compress
  }
  'read_sim_log' {
   $pat=if($r.titlePattern){[string]$r.titlePattern}else{'Simulation Log|仿真日志|VSM Simulation Log'}
   $foundTitle=$null
   $foundSource='window'
   $usedOcr=$false
   $savedPath=$null
   $lines=[Collections.Generic.List[string]]::new()
   $seen=[Collections.Generic.HashSet[string]]::new()
   $toolHandles=@([DesktopNative]::FindToolWindows([uint32]$proc.Id,$pat,$true,$h))
   # If tool window is not visible yet and openTab=true, scan ONLY the "&Debug" top-level menu for a matching popup item
   if($toolHandles.Count -eq 0 -and $r.openTab){
    $dbgMenu=[DesktopNative]::GetMenu($h)
    $mCnt=[DesktopNative]::GetMenuItemCount($dbgMenu)
    [uint32]$targetCmd=0
    for($mi=0;$mi -lt $mCnt;$mi++){
     $topSb=[Text.StringBuilder]::new(128); [void][DesktopNative]::GetMenuString($dbgMenu,$mi,$topSb,128,1024)
     $topName=(($topSb.ToString() -replace '&','').Trim())
     if($topName -notmatch '^(Debug|调试)$'){continue}
     $sub=[DesktopNative]::GetSubMenu($dbgMenu,$mi)
     if($sub -eq [IntPtr]::Zero){continue}
     $refresh=[IntPtr]::Zero
     [void][DesktopNative]::SendMessageRaw($h,279,$sub,[IntPtr]$mi,2,1000,[ref]$refresh)
     $sCnt=[DesktopNative]::GetMenuItemCount($sub)
     for($si=0;$si -lt $sCnt;$si++){
      if([DesktopNative]::GetSubMenu($sub,$si) -ne [IntPtr]::Zero){continue}
      $sb=[Text.StringBuilder]::new(256); [void][DesktopNative]::GetMenuString($sub,$si,$sb,256,1024)
      $mn=($sb.ToString() -replace '&','')
      if($mn -match $pat -and $mn -notmatch 'View Simulation Log'){
       $st=[DesktopNative]::GetMenuState($sub,$si,1024)
       $cid=[DesktopNative]::GetMenuItemID($sub,$si)
       if(($st -band 3) -eq 0 -and $cid -gt 0 -and $cid -lt [uint32]::MaxValue){ $targetCmd=$cid; break }
      }
     }
     if($targetCmd -gt 0){break}
    }
    if($targetCmd -gt 0){
     $mRes=[IntPtr]::Zero
     [void][DesktopNative]::SendMessageTimeout($h,273,[IntPtr][int]$targetCmd,$null,2,2000,[ref]$mRes)
     $openClock=[Diagnostics.Stopwatch]::StartNew()
     while($openClock.ElapsedMilliseconds -lt 1000){
      $toolHandles=@([DesktopNative]::FindToolWindows([uint32]$proc.Id,$pat,$true,$h))
      if($toolHandles.Count -gt 0){break}
      Start-Sleep -Milliseconds 50
     }
    }
   }
   $winTargets=[Collections.Generic.List[object]]::new()
   $bottomCutoff=$rect.Bottom-48
   foreach($th in $toolHandles){
    try {
     $tb=[Text.StringBuilder]::new(256); [void][DesktopNative]::GetWindowText($th,$tb,256)
     $wn=$tb.ToString()
     if($wn -match ' - Proteus\b'){continue}
     $winTargets.Add([pscustomobject]@{hwnd=$th;title=$wn;el=[Windows.Automation.AutomationElement]::FromHandle($th)})
    } catch {}
   }
   if($winTargets.Count -eq 0){
    $topNow=[Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,$pc)
    foreach($w in $topNow){
     try {
      $wn=[string]$w.Current.Name
      $wh=[IntPtr]$w.Current.NativeWindowHandle
      $wbr=$w.Current.BoundingRectangle
      if($wh -ne $h -and $wn -match $pat -and $wn -notmatch '^(No|\d+)\s+Messages?$' -and !$wbr.IsEmpty -and $wbr.Height -ge 40){
       $winTargets.Add([pscustomobject]@{hwnd=$wh;title=$wn;el=$w})
      }
     } catch {}
    }
   }
   if($winTargets.Count -gt 0){
    $target=$winTargets[0]
    $foundTitle=if([string]::IsNullOrWhiteSpace($target.title)){'Simulation Log'}else{[string]$target.title}
    $lineCond=[Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]@(
     [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem),
     [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::TreeItem),
     [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::DataItem),
     [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Text),
     [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit),
     [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document)
    ))
    $els=$target.el.FindAll([Windows.Automation.TreeScope]::Descendants,$lineCond)
    foreach($el in $els){
     try {
      $txt=''
      $vp=$null
      if($el.Current.ClassName -eq 'Edit' -and $el.Current.NativeWindowHandle){$txt=[DesktopNative]::ReadText([IntPtr]$el.Current.NativeWindowHandle)}
      elseif($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$vp)){$txt=[string]$vp.Current.Value}
      if([string]::IsNullOrWhiteSpace($txt)){$txt=[string]$el.Current.Name}
      foreach($ln in ($txt -split '\r?\n')){
       $tr=$ln.Trim()
       if($tr.Length -gt 0 -and $tr -notmatch '^(OK|Cancel|Close|Help|Clear|Save)$' -and $seen.Add($tr)){
        $lines.Add($tr)
        if($lines.Count -ge 200){break}
       }
      }
     } catch {}
     if($lines.Count -ge 200){break}
    }
    # Proteus 8.17 Qt QTool windows have 0 UIA descendants -> capture via PrintWindow + offline Windows OCR!
    if($lines.Count -eq 0 -and $target.hwnd -ne [IntPtr]::Zero){
     $wr=[DesktopNative+RECT]::new()
     if([DesktopNative]::GetWindowRect($target.hwnd,[ref]$wr) -and ($wr.Right-$wr.Left) -ge 80 -and ($wr.Bottom-$wr.Top) -ge 40){
      $tw=$wr.Right-$wr.Left; $tht=$wr.Bottom-$wr.Top
      $bmp=[Drawing.Bitmap]::new($tw,$tht)
      $g=[Drawing.Graphics]::FromImage($bmp)
      try {
       $dc=$g.GetHdc()
       try { $ok=[DesktopNative]::PrintWindow($target.hwnd,$dc,2) } finally { $g.ReleaseHdc($dc) }
       if($ok -and ![DesktopNative]::IsBlack($bmp)){
        $saveP=if($r.output){[string]$r.output}else{''}
        $ocrLines=@(Ocr-BitmapRows $bmp $saveP)
        if($saveP){$savedPath=$saveP}
        $foundSource='qtool_ocr'
        $usedOcr=$true
        foreach($ol in $ocrLines){
         $tr=$ol.Trim()
         if($tr.Length -gt 0 -and $seen.Add($tr)){
          $lines.Add($tr)
          if($lines.Count -ge 200){break}
         }
        }
       }
      } finally { $g.Dispose(); $bmp.Dispose() }
     }
    }
   }
   $allToolTitles=[Collections.Generic.List[string]]::new()
   foreach($ah in @([DesktopNative]::FindToolWindows([uint32]$proc.Id,'.',$false,$h))){
    try {
     $atb=[Text.StringBuilder]::new(256); [void][DesktopNative]::GetWindowText($ah,$atb,256)
     $at=$atb.ToString()
     if($at -and $at -notmatch ' - Proteus\b|^PDS$|^Default IME$|^MSCTFIME UI$|^DDE Server Window$|^GDI\+ Window' -and !$allToolTitles.Contains($at)){
      $allToolTitles.Add($at)
     }
    } catch {}
   }
   $closedCount=0
   $closedAfter=$false
   if($r.closeAfter -and $winTargets.Count -gt 0){
    $closedAfter=$true
    foreach($wt in $winTargets){
     try {
      $wh=[IntPtr]$wt.hwnd
      if($wh -ne [IntPtr]::Zero -and $wh -ne $h){
       $cRes=[IntPtr]::Zero
       [void][DesktopNative]::SendMessageTimeout($wh,16,[IntPtr]::Zero,$null,2,500,[ref]$cRes)
       $closeWait=[Diagnostics.Stopwatch]::StartNew()
       while($closeWait.ElapsedMilliseconds -lt 150 -and [DesktopNative]::IsWindowVisible($wh)){ Start-Sleep -Milliseconds 15 }
       if([DesktopNative]::IsWindowVisible($wh)){ [void][DesktopNative]::ShowWindow($wh,0) }
       $closedCount++
      }
     } catch {}
    }
   }
   $resObj=@{pid=$proc.Id;found=($null -ne $foundTitle);title=$foundTitle;source=$foundSource;ocr=$usedOcr;lines=@($lines);availableToolWindows=@($allToolTitles);closedAfter=$closedAfter;closedCount=$closedCount}
   if($savedPath){$resObj.path=$savedPath}
   $resObj | ConvertTo-Json -Depth 4 -Compress
  }
  'close_tool_windows' {
   $pat=if($r.titlePattern){[string]$r.titlePattern}else{'.'}
   $hideFallback=if($null -ne $r.hideFallback){[bool]$r.hideFallback}else{$true}
   $closedTitles=[Collections.Generic.List[string]]::new()
   $remaining=[Collections.Generic.List[string]]::new()
   foreach($th in @([DesktopNative]::FindToolWindows([uint32]$proc.Id,$pat,$true,$h))){
    try {
     $tb=[Text.StringBuilder]::new(256); [void][DesktopNative]::GetWindowText($th,$tb,256)
     $tn=$tb.ToString()
     if($th -eq $h -or !$tn -or $tn -match ' - Proteus\b|^PDS$|^Default IME$|^MSCTFIME UI$|^DDE Server Window$|^GDI\+ Window'){continue}
     $cRes=[IntPtr]::Zero
     [void][DesktopNative]::SendMessageTimeout($th,16,[IntPtr]::Zero,$null,2,500,[ref]$cRes)
     $cw=[Diagnostics.Stopwatch]::StartNew()
     while($cw.ElapsedMilliseconds -lt 150 -and [DesktopNative]::IsWindowVisible($th)){ Start-Sleep -Milliseconds 15 }
     if([DesktopNative]::IsWindowVisible($th) -and $hideFallback){ [void][DesktopNative]::ShowWindow($th,0) }
     if([DesktopNative]::IsWindowVisible($th)){ $remaining.Add($tn) } else { $closedTitles.Add($tn) }
    } catch {}
   }
   @{pid=$proc.Id;closedCount=$closedTitles.Count;closedTitles=@($closedTitles);remainingVisible=@($remaining)} | ConvertTo-Json -Depth 4 -Compress
  }
  'keys' {[Windows.Forms.SendKeys]::SendWait([string]$r.keys); '{"inputSent":true,"verified":false}'}
  'text' {
   [DesktopNative]::SendUnicodeText([string]$r.text)
   '{"inputSent":true,"verified":false}'
  }
  'label_points' {
   $items=@($r.items)
   if($items.Count -lt 1 -or $items.Count -gt 50){throw 'Expected 1..50 label items'}
   $dlgPattern=if($r.dialogPattern){[string]$r.dialogPattern}else{'Label|Terminal|Wire|标号'}
   $settle=if($null -ne $r.settleMs){[Math]::Max(0,[Math]::Min(500,[int]$r.settleMs))}else{50}
   $results=[Collections.Generic.List[object]]::new()
   $failedAt=-1
   $loopClock=[Diagnostics.Stopwatch]::StartNew()
   for($idx=0;$idx -lt $items.Count;$idx++){
    if($loopClock.ElapsedMilliseconds -gt 28000){
     $results.Add(@{x=[int]$items[$idx].x;y=[int]$items[$idx].y;label=[string]$items[$idx].label;applied=$false;error='Label time budget reached; inspect partial result'})
     $failedAt=$idx
     break
    }
    $item=$items[$idx]
    $clicked=$false
    try {
     [void][DesktopNative]::GetWindowRect($h,[ref]$rect)
     if($r.expectedX -ne $rect.Left -or $r.expectedY -ne $rect.Top -or $r.expectedWidth -ne ($rect.Right-$rect.Left) -or $r.expectedHeight -ne ($rect.Bottom-$rect.Top)){
      throw 'Window moved since snapshot; capture again.'
     }
     [uint32]$activePid=0
     [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$activePid)
     if($activePid -ne $proc.Id){throw 'Target application lost focus'}
     if([DesktopNative]::ExportDialog($proc.Id) -ne [IntPtr]::Zero){throw 'Unexpected dialog already open before clicking'}
     $wW=$rect.Right-$rect.Left; $wH=$rect.Bottom-$rect.Top
     if($item.x -lt 0 -or $item.y -lt 0 -or $item.x -ge $wW -or $item.y -ge $wH){throw 'Coordinates outside application window'}
     $pt=[DesktopNative+POINT]::new($rect.Left+[int]$item.x,$rect.Top+[int]$item.y)
     [uint32]$ptPid=0; [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::WindowFromPoint($pt),[ref]$ptPid)
     if($ptPid -ne $proc.Id){throw 'Label target point is occluded by another application'}
     [void][DesktopNative]::SetCursorPos($pt.X,$pt.Y)
     Wait-DesktopIdle $proc 15 40
     $actual=[Windows.Forms.Cursor]::Position
     if([Math]::Abs($actual.X-$pt.X) -gt 2 -or [Math]::Abs($actual.Y-$pt.Y) -gt 2){
      $clip=[DesktopNative+RECT]::new(); [void][DesktopNative]::GetClipCursor([ref]$clip)
      throw "Cursor clipped or moved; expected=($($pt.X),$($pt.Y)) actual=($($actual.X),$($actual.Y)) clipRect=($($clip.Left),$($clip.Top),$($clip.Right),$($clip.Bottom)); input cancelled"
     }
     $clicked=$true
     $clicks=if($item.double){2}else{1}
     for($c=0;$c -lt $clicks;$c++){
      [DesktopNative]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
      [DesktopNative]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
      if($c+1 -lt $clicks){Start-Sleep -Milliseconds 50}
     }
     $openClock=[Diagnostics.Stopwatch]::StartNew()
     $dlg=[IntPtr]::Zero
     while($openClock.ElapsedMilliseconds -lt 1200){
      $dlg=[DesktopNative]::ExportDialog($proc.Id)
      if($dlg -ne [IntPtr]::Zero){break}
      Start-Sleep -Milliseconds 15
     }
     if($dlg -eq [IntPtr]::Zero){
      $results.Add(@{x=[int]$item.x;y=[int]$item.y;label=[string]$item.label;applied=$false;error='Label dialog did not open (missed wire/terminal?)'})
      $failedAt=$idx
      break
     }
     $tb=[Text.StringBuilder]::new(256); [void][DesktopNative]::GetWindowText($dlg,$tb,256)
     $dlgTitle=$tb.ToString()
     if($dlgTitle -notmatch $dlgPattern){
      [uint32]$fgNow=0; [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$fgNow)
      if($fgNow -eq $proc.Id){[Windows.Forms.SendKeys]::SendWait('{ESC}')}
      $results.Add(@{x=[int]$item.x;y=[int]$item.y;label=[string]$item.label;applied=$false;error="Unexpected dialog `"$dlgTitle`""})
      $failedAt=$idx
      break
     }
     Start-Sleep -Milliseconds 35
     $useClearAll=([bool]$r.clearAll) -or ([bool]$item.clearAll) -or ($dlgTitle -match 'Terminal|标号')
     if($useClearAll){
      [Windows.Forms.SendKeys]::SendWait('^a')
      Start-Sleep -Milliseconds 15
      [Windows.Forms.SendKeys]::SendWait('{BACKSPACE}')
      Start-Sleep -Milliseconds 15
     } else {
      [Windows.Forms.SendKeys]::SendWait('{HOME}+{END}')
      Start-Sleep -Milliseconds 15
     }
     [DesktopNative]::SendUnicodeText([string]$item.label)
     Start-Sleep -Milliseconds 20
     [Windows.Forms.SendKeys]::SendWait('{ENTER}')
     $closeClock=[Diagnostics.Stopwatch]::StartNew()
     $closed=$false
     while($closeClock.ElapsedMilliseconds -lt 1000){
      if([DesktopNative]::ExportDialog($proc.Id) -eq [IntPtr]::Zero){$closed=$true;break}
      Start-Sleep -Milliseconds 15
     }
     if(!$closed){
      [uint32]$fgNow=0; [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$fgNow)
      if($fgNow -eq $proc.Id){[Windows.Forms.SendKeys]::SendWait('{ESC}')}
      $results.Add(@{x=[int]$item.x;y=[int]$item.y;label=[string]$item.label;applied=$false;error='Label dialog did not close after Enter'})
      $failedAt=$idx
      break
     }
     if($settle -gt 0){Start-Sleep -Milliseconds $settle}
     $results.Add(@{x=[int]$item.x;y=[int]$item.y;label=[string]$item.label;applied=$true})
    } catch {
     if($clicked){
      [uint32]$fgNow=0; [void][DesktopNative]::GetWindowThreadProcessId([DesktopNative]::GetForegroundWindow(),[ref]$fgNow)
      if($fgNow -eq $proc.Id){[Windows.Forms.SendKeys]::SendWait('{ESC}')}
     }
     $results.Add(@{x=[int]$item.x;y=[int]$item.y;label=[string]$item.label;applied=$false;error=$_.Exception.Message})
     $failedAt=$idx
     break
    }
   }
   $labeled=@($results | Where-Object {$_.applied}).Count
   @{labeled=$labeled;total=$items.Count;failedAt=$failedAt;results=$results} | ConvertTo-Json -Depth 6 -Compress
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
   if ($matches.Count -eq 0 -and $r.scrollIntoView -and $r.type -eq 'ControlType.ListItem' -and $r.name) {
    $offMatches=@(foreach($item in $all){
     $c=$item.Cached
     if((!$r.automationId -or $c.AutomationId -eq $r.automationId) -and (!$r.class -or $c.ClassName -eq $r.class) -and ($c.Name -ieq $r.name) -and ($c.ControlType.ProgrammaticName -eq $r.type)){$item}
    })
    if ($offMatches.Count -eq 1) {
     $offEl=$offMatches[0]
     $sp=$null
     if ($offEl.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$sp)) {
      try {
       $sp.ScrollIntoView()
       Wait-DesktopIdle $proc 40
      } catch {}
     }
     if ($offEl.Current.IsOffscreen) {
      $par=[Windows.Automation.TreeWalker]::RawViewWalker.GetParent($offEl)
      $lbHwnd=if($par){[IntPtr]$par.Current.NativeWindowHandle}else{[IntPtr]::Zero}
      if ($lbHwnd -ne [IntPtr]::Zero) {
       $idxRes=[IntPtr]::Zero
       $sent=[DesktopNative]::SendMessageTimeout($lbHwnd,418,[IntPtr](-1),[string]$r.name,2,2000,[ref]$idxRes) # LB_FINDSTRINGEXACT
       if ($sent -ne [IntPtr]::Zero) {
        $lbIdx=[BitConverter]::ToInt32([BitConverter]::GetBytes($idxRes.ToInt64()),0)
        if ($lbIdx -ge 0) {
         $topRes=[IntPtr]::Zero
         [void][DesktopNative]::SendMessageRaw($lbHwnd,407,[IntPtr]$lbIdx,[IntPtr]::Zero,2,2000,[ref]$topRes) # LB_SETTOPINDEX
         Wait-DesktopIdle $proc 50
        }
       }
      }
     }
     $matches=@($offEl)
    }
   }
   if ($matches.Count -ne 1) {throw "Selector matched $($matches.Count) controls; require exactly one."}
   $el=$matches[0]
   $live=$el.Current
   if($exportControl -and ![DesktopNative]::IsChild([IntPtr]$dialog.NativeWindowHandle,[IntPtr]$live.NativeWindowHandle)){
    throw 'Netlist control does not belong to the active dialog'
   }
   if(!$live.IsEnabled -or $live.IsOffscreen -or ($r.automationId -and $live.AutomationId -ne $r.automationId) -or ($r.class -and $live.ClassName -ne $r.class) -or ($r.name -and $live.Name -ne $r.name) -or ($r.type -and $live.ControlType.ProgrammaticName -ne $r.type)){throw 'Selected control changed or disabled; inspect before continuing'}
   if($r.action -eq 'set_value') {
    $pat=$null
    if($el.Current.ClassName -eq 'ComboBox' -or $el.Current.ControlType.ProgrammaticName -eq 'ControlType.ComboBox'){
     $ch=[IntPtr]$el.Current.NativeWindowHandle
     if($ch -eq [IntPtr]::Zero){throw 'ComboBox has no window handle'}
     $idxRes=[IntPtr]::Zero
     $sent=[DesktopNative]::SendMessageTimeout($ch,344,[IntPtr](-1),[string]$r.value,2,2000,[ref]$idxRes) # CB_FINDSTRINGEXACT
     if($sent -eq [IntPtr]::Zero){throw 'ComboBox CB_FINDSTRINGEXACT timed out'}
     $cbIdx=[BitConverter]::ToInt32([BitConverter]::GetBytes($idxRes.ToInt64()),0)
     if($cbIdx -lt 0){
      $sent=[DesktopNative]::SendMessageTimeout($ch,332,[IntPtr](-1),[string]$r.value,2,2000,[ref]$idxRes) # CB_FINDSTRING prefix
      if($sent -eq [IntPtr]::Zero){throw 'ComboBox CB_FINDSTRING timed out'}
      $cbIdx=[BitConverter]::ToInt32([BitConverter]::GetBytes($idxRes.ToInt64()),0)
     }
     if($cbIdx -lt 0){throw "ComboBox option `"$($r.value)`" not found"}
     $selRes=[IntPtr]::Zero
     $selSent=[DesktopNative]::SendMessageRaw($ch,334,[IntPtr]$cbIdx,[IntPtr]::Zero,2,2000,[ref]$selRes) # CB_SETCURSEL
     if($selSent -eq [IntPtr]::Zero){throw 'ComboBox CB_SETCURSEL timed out'}
     $par=[DesktopNative]::GetParent($ch)
     if($par -ne [IntPtr]::Zero){
      $cid=[DesktopNative]::GetDlgCtrlID($ch)
      $wp=[IntPtr]((1 -shl 16) -bor ($cid -band 0xFFFF)) # CBN_SELCHANGE
      $notRes=[IntPtr]::Zero
      [void][DesktopNative]::SendMessageRaw($par,273,$wp,$ch,2,2000,[ref]$notRes)
     }
     $actual=[DesktopNative]::ReadText($ch)
     @{verified=($actual -ieq [string]$r.value);value=$actual} | ConvertTo-Json -Compress
    }
    elseif($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pat)){$pat.SetValue([string]$r.value);$actual=$pat.Current.Value;@{verified=($actual -eq [string]$r.value);value=$actual} | ConvertTo-Json -Compress}
    elseif($el.Current.ClassName -eq 'Edit'){
     $eh=[IntPtr]$el.Current.NativeWindowHandle;$res=[IntPtr]::Zero
     [void][DesktopNative]::SendMessageTimeout($eh,12,[IntPtr]::Zero,[string]$r.value,2,2000,[ref]$res)
     $actual=[DesktopNative]::ReadText($eh)
     @{verified=($actual -eq [string]$r.value);value=$actual} | ConvertTo-Json -Compress
    }else{throw 'Control has no writable value'}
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
     Wait-DesktopIdle $proc 30 120
     if($isStaticToolbar){
      $tKey="$($proc.Id)|$(($rect.Right-$rect.Left))|$(($rect.Bottom-$rect.Top))|$($r.automationId)|$([string]$r.name)"
      $script:ToolbarCache[$tKey]=@{rx=($pt.X-$rect.Left);ry=($pt.Y-$rect.Top)}
     }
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
