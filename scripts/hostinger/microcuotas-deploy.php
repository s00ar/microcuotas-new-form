<?php
// Install alongside public_html, outside the document root. PHP CLI only.
if (PHP_SAPI !== 'cli') exit(1);
const SITE = 'https://app.microcuotas.com.ar';
const RAW = 'https://raw.githubusercontent.com/s00ar/microcuotas-new-form/hostinger-dist/';
const API = 'https://api.github.com/repos/s00ar/microcuotas-new-form/';
function ensure($ok, $why) {
    if (!$ok) throw new RuntimeException($why);
}
function download($url, $limit = 100000) {
    $c = curl_init($url);
    $bytes = '';
    curl_setopt_array($c, [
        CURLOPT_USERAGENT => 'Microcuotas-release/1',
        CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => 30,
        CURLOPT_WRITEFUNCTION => function ($ch, $s) use (&$bytes, $limit) {
            if (strlen($bytes)+strlen($s)>$limit) return 0;
            $bytes .= $s;
            return strlen($s);
        }
    ]);
    $ok = curl_exec($c);
    ensure($ok && curl_getinfo($c,CURLINFO_HTTP_CODE) === 200,
        'HTTP '.curl_getinfo($c,CURLINFO_HTTP_CODE).' '.curl_error($c).' '.parse_url($url,PHP_URL_PATH));
    return $bytes;
}
function replaceFile($path, $data) {
    $temp = $path.'.'.bin2hex(random_bytes(6)).'.tmp';
    ensure(file_put_contents($temp,$data) === strlen($data), 'write failed');
    ensure(chmod($temp,0644) && rename($temp,$path), 'rename failed');
}
function releaseFiles($m) {
    ensure($m['frontend'] === SITE && $m['firebaseProjectId'] === 'microcuotas-dev', 'wrong destination');
    ensure(preg_match('/^[a-f0-9]{40}$/D',$m['gitHead']) && is_int($m['run']) && $m['run']>0, 'bad metadata');
    ensure(preg_match('/^\d+\.\d+\.\d+$/D',$m['version']) && count($m['files']) <= 80,'bad version or count');
    $files = [];
    $total = 0;
    foreach ($m['files'] as $f) {
        $p = $f['path'];
        ensure(in_array($p,['index.html','asset-manifest.json','404.html','robots.txt','manifest.json','favicon.ico','logo-blanco.png'],true) ||
            preg_match('~^static/(js|css|media)/[a-zA-Z0-9_.-]+\.[a-f0-9]{8,}(\.chunk)?\.(js(\.LICENSE\.txt)?|css|png|svg|jpg|webp|woff2?)$~D',$p),'bad path');
        ensure(!isset($files[$p]) && preg_match('/^[a-f0-9]{64}$/D',$f['sha256']) && is_int($f['bytes']) && $f['bytes']>0 && $f['bytes']<=10000000,'bad file');
        $total += $f['bytes'];
        $files[$p] = $f;
    }
    ensure(isset($files['index.html'],$files['asset-manifest.json']) && $total<=25000000, 'bad package');
    return $files;
}
function deploy($base,$apply,$get) {
    $root = $base.'/public_html/app';
    ensure(realpath($root)===str_replace('/',DIRECTORY_SEPARATOR,$root) && is_file($root.'/.htaccess') && is_writable($root),'wrong root');
    $work = $base.'/.microcuotas-releases';
    ensure(is_dir($work) || mkdir($work,0700),'private storage');
    $lock = fopen($work.'/lock','c');
    ensure(flock($lock,LOCK_EX|LOCK_NB),'busy');
    $raw = $get(RAW.'release.json');
    $m = json_decode($raw,true,32,JSON_THROW_ON_ERROR);
    $files = releaseFiles($m);
    $run = $m['run'];
    $state = $work.'/active.json';
    if (is_file($state)) {
        $active = json_decode(file_get_contents($state),true,32,JSON_THROW_ON_ERROR);
        if ($active['run'] >= $run) return 'Current '.$active['run'];
    }
    $ci = json_decode($get(API.'actions/runs/'.$run),true,64,JSON_THROW_ON_ERROR);
    ensure($ci['head_sha']===$m['gitHead'] && $ci['head_branch']==='release/hostinger' &&
        $ci['path']==='.github/workflows/hostinger.yml' && $ci['event']==='push' &&
        $ci['conclusion']==='success','unverified build');
    $staged = [];
    foreach ($files as $p=>$f) {
        $local = $root.'/'.$p;
        ensure(!is_link($local) && realpath(dirname($local))===str_replace('/',DIRECTORY_SEPARATOR,dirname($local)),'unexpected directory');
        $data = $get(RAW.$p,$f['bytes']);
        ensure(strlen($data)===$f['bytes'] && hash('sha256',$data)===$f['sha256'],'checksum '.$p);
        $staged[$p]=$data;
    }
    $assets = json_decode($staged['asset-manifest.json'],true,16,JSON_THROW_ON_ERROR);
    foreach ($assets['files'] as $asset) ensure(isset($files[ltrim($asset,'/')]),'missing asset');
    $critical = [];
    foreach (['main.js','main.css'] as $key) {
        $p = ltrim($assets['files'][$key],'/');
        ensure(isset($files[$p]) && strpos($staged['index.html'],'"/'.$p.'"')!==false,'bad HTML');
        $critical[]=$p;
    }
    $js = $staged[$critical[0]];
    ensure(strpos($js,'microcuotas-dev.firebaseapp.com')!==false && strpos($js,'v'.$m['version'])!==false,'unexpected bundle');
    $old = file_get_contents($root.'/index.html');
    ensure($old && strpos($old,'/static/js/main.')!==false,'unexpected live site');
    if (!$apply) return 'READY '.$run.' '.$m['version'].' '.count($files).' files';
    $backup=$work.'/before-'.$run.'-'.bin2hex(random_bytes(4));
    ensure(mkdir($backup,0700),'backup');
    $restore=[];
    $html=$staged['index.html'];
    unset($staged['index.html']);
    $staged['index.html']=$html;
    ensure($get(RAW.'release.json')===$raw,'release changed');
    try {
        foreach ($staged as $p=>$data) {
            $dest=$root.'/'.$p;
            if (is_file($dest)) {
                if (hash_file('sha256',$dest)===$files[$p]['sha256']) continue;
                ensure(strpos($p,'static/')!==0,'immutable file conflict');
                ensure(copy($dest,$backup.'/'.$p),'backup failed');
                $restore[$p]=$backup.'/'.$p;
            }
            if ($p==='index.html') {
                ensure(file_get_contents($dest)===$old,'live site changed');
                foreach ($critical as $asset) {
                    ensure(hash('sha256',$get(SITE.'/'.$asset,10000000))===$files[$asset]['sha256'],'public asset '.$asset);
                }
            }
            replaceFile($dest,$data);
        }
        foreach (['/','/login'] as $route) {
            ensure(hash('sha256',$get(SITE.$route.'?release='.$run))===$files['index.html']['sha256'],'public HTML '.$route);
        }
        replaceFile($state,$raw);
    } catch (Throwable $e) {
        foreach (array_reverse($restore,true) as $p=>$file) replaceFile($root.'/'.$p,file_get_contents($file));
        throw $e;
    }
    return 'ACTIVE '.$run.' '.$m['version'];
}
if (realpath($_SERVER['SCRIPT_FILENAME'])===__FILE__) {
    try {
        echo deploy(__DIR__,in_array('--apply',$argv,true),'download').PHP_EOL;
    } catch (Throwable $e) {
        echo 'STOP '.$e->getMessage().PHP_EOL;
        exit(1);
    }
}
