<?php
require __DIR__.'/microcuotas-deploy.php';
$dist = realpath($argv[1]);
$manifest=json_decode(file_get_contents($dist.'/release.json'),true);
$base = sys_get_temp_dir().DIRECTORY_SEPARATOR.'mc-'.bin2hex(random_bytes(6));
$root = $base.'/public_html/app';
foreach (['css','js','media'] as $dir) mkdir($root.'/static/'.$dir,0755,true);
file_put_contents($root.'/.htaccess','untouched');
$old='<script src="/static/js/main.previous.js"></script>';
file_put_contents($root.'/index.html',$old);
file_put_contents($root.'/asset-manifest.json','previous');
$mode='ok';
$get=function($url) use ($root,$dist,$manifest,&$mode) {
    if (str_starts_with($url,API)) return json_encode(['head_branch'=>'release/hostinger',
        'head_sha'=>$manifest['gitHead'],'event'=>'push','conclusion'=>'success','path'=>'.github/workflows/hostinger.yml']);
    if (str_starts_with($url,RAW)) {
        $p=substr($url,strlen(RAW));
        if ($mode==='tamper' && $p==='index.html') return 'bad';
        return file_get_contents($dist.'/'.$p);
    }
    $p=parse_url($url,PHP_URL_PATH);
    if ($mode==='rollback' && $p==='/login') return 'bad';
    return file_get_contents($root.(in_array($p,['/','/login'])?'/index.html':$p));
};
echo deploy($base,false,$get).PHP_EOL;
foreach (['tamper'=>'checksum index.html','rollback'=>'public HTML /login'] as $mode=>$why) {
    try { deploy($base,true,$get); throw new Exception('expected rejection'); }
    catch (RuntimeException $e) { ensure($e->getMessage()===$why,$e->getMessage()); }
    ensure(file_get_contents($root.'/index.html')===$old && file_get_contents($root.'/asset-manifest.json')==='previous','original changed');
    echo "PASS $mode\n";
}
$mode='ok';
ensure(str_starts_with(deploy($base,true,$get),'ACTIVE'),'activation');
ensure(str_starts_with(deploy($base,true,$get),'Current'),'repeat');
ensure(file_get_contents($root.'/.htaccess')==='untouched','rewrites changed');
foreach ($manifest['files'] as $f) ensure(hash_file('sha256',$root.'/'.$f['path'])===$f['sha256'],'hash');
echo "PASS deploy, hashes, idempotency\n";
