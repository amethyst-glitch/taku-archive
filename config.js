// ここだけ書き換えればOK。
// supabaseUrl と supabaseAnonKey が空のままだと「デモモード」で動きます（データは保存されません）。
export const CONFIG = {
  appName: '卓アーカイブ',
  supabaseUrl: 'https://coeurnbnggvpiqokjnil.supabase.co',
  supabaseAnonKey: 'sb_publishable_QG5OhEH0Vk-0mOFFfYYdVg_pf2OVmQt',  // 公開してよいキーです
  // Character の「ジャンル」の選択肢。増やしたいときはここに追加するだけ
  genres: ['探偵と刑事', '遺書屋', '過去編'],
  memberColors: {
    'ふみ': '#d16a8a',
    'さよ': '#4f86c9',
  },
};
